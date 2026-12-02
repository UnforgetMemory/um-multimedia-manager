# ADR-094: 记录视图会话级存储（记录 → 电影 → 记录不再丢上下文）

- **日期**: 2026-12-02
- **状态**: Accepted（`records/records-session.ts` 会话级 store + 长生命周期 effect scope；+3 单测；web e2e 15 passed）
- **前置**: ADR-062（记录视图拆壳）、ADR-090（umreview M4：状态随 `v-if` 卸载丢失）
- **范围**: `apps/web/src/records/records-session.ts`（新）、`apps/web/src/records/RecordsView.vue`、
  `apps/extension/tests/unit/web/web-records-session.spec.ts`（新）

## 问题（ADR-090 M4）

`App.vue` 用 `v-if="view === 'records'"` 挂载 `RecordsView`。拆分前这些状态在常驻的 `App.vue`
setup 里；拆分后全部变成 `RecordsView.vue` 的局部 ref：库选择、状态筛选、搜索词、页码、
当前行、详情选中、导出中、错误。因此「记录 → 电影 → 记录」会重置成无筛选、第 1 页、无选中。

## 决策：会话级 store（不用 `<KeepAlive>`）

| 方案                                    | 取舍                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| `<KeepAlive>`                           | 缓存 DOM，但 RecordsView 的 **`window` 级 `/` 快捷键**不随卸载消失，电影视图期间仍会抢焦点 |
| **会话级 store + effect scope**（采用） | 状态跨卸载保留；DOM 与快捷键仍正常挂/卸；返回时刷新数据                                    |

### 关键实现约束（第一版踩过的坑）

`<script setup>` 的模板**只自动解包编译器能证明是 ref 的绑定**。第一版把
`const { stores, entries, ... } = useRecordsSession()` 直接放进模板，结果模板里
`stores.length` 读到的是 **ref 对象**（`undefined`）→ 记录视图整页报错。

因此 store 暴露的是 **reactive 代理**，模板读 `state.stores` / `records.entries`：

```ts
const state = reactive({ stores: [], activeStore: '', error: '', selected: null, exporting: false });
const query = useRecordsQuery({
  activeStore: toRef(state, 'activeStore'),
  stores: toRef(state, 'stores'),
  error: toRef(state, 'error'),
  ...
});
return { state, records: reactive(query) as RecordsQueryView, loadRecordsData };
```

- `reactive` 会解包嵌套 ref/computed → 模板读到的是普通值；
- `v-model="records.statusFilter"` 直接写 reactive 属性，仍然触发查询；
- 长生命周期 `effectScope` 让 `useRecordsQuery` 的 watcher 在视图卸载后继续生效；
- `RecordsView` 每次挂载调用 `loadRecordsData()` 刷新当前库当前页，**不清空**筛选/页码/选中。

## 测试（+3 例）

1. 重复 `useRecordsSession()` 返回同一 store；store/筛选/搜索/offset/selected 保留；
2. 返回记录视图只刷新当前库当前页，筛选/分页/选中项不变；
3. `resetRecordsSessionForTests()` 停止旧 scope，下一次拿到全新会话。

**bite**：把单例条件改成 `if (true)`（每次新建）→ 同一会话断言 **1 failed**；复原 **3 passed**。

## 验证

| 项                                               | 结果                      |
| ------------------------------------------------ | ------------------------- |
| `web-records-session.spec`                       | ✅ 3 passed               |
| `web:build`                                      | ✅ 0                      |
| web e2e（records / motion-app / reflow）         | ✅ **15 passed（32.7s）** |
| `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §65                |

## 已知边界

- 会话 store 生命周期 = 整个 SPA 页面；刷新浏览器自然重置；
- 返回时刷新当前筛选当前页，不回到第 1 页；
- 视图卸载不取消在途请求（这是保留状态的一部分），响应仍受 `useRecordsQuery` 的 ticket 保护。

## 过程教训

用「全词替换」把组件标识符改成 `state.*` / `records.*` 时，**属性名与 i18n 键也会被替换**：
`class="stores"` → `class="state.stores"`、`t('pager.offset')` → `t('pager.records.offset')`、
`:loading` → `:records.loading`，一次性打红 3 条 e2e。批量改名必须限定在表达式上下文，改完先跑
`web:build` + 一条冒烟，再跑整套。
