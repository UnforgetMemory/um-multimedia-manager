# ADR-057: 把 App.vue 的记录查询状态机抽成 `useRecordsQuery`（尺寸门禁泄压 + 竞态可单测）

- **日期**: 2026-12-01
- **状态**: Accepted（`App.vue` **598 → 502 行**；竞态分支首次有确定性单测）
- **前置**: ADR-038（web 首屏性能约束）、ADR-039/049（composable 提取纪律）、`records-view.ts` 的既有抽取先例
- **范围**: `apps/web/src/use-records-query.ts`（新）、`apps/web/src/App.vue`、`apps/extension/tests/unit/web/web-records-query.spec.ts`（新）

## 背景

`apps/web/src/App.vue` 是仓库里最贴 600 行尺寸门禁的文件之一（598 行）。它同时承担：视图路由、顶栏、
主题/语言、库侧栏、**记录镜像的筛选/分页/取数**、记录详情浮层、整库导出、快捷键、bootstrap 编排。

其中「记录镜像的筛选 + 分页 + 取数」是完全内聚的一块（约 150 行），且它承载了全部**竞态敏感**逻辑：

1. 快速切库时，慢的旧响应后到会覆盖新数据（实测：侧栏已是 douban，表格显示 neodb 的行）；
2. 外部 sync 删行导致当前偏移越界（停在「第 1 / 1 页」却显示「该库暂无记录」）；
3. 「下一页」判据必须用服务端总数，否则总数恰为整页时能翻到不存在的第 2 页（实测 50 条 → 第 2 / 1 页）。

这三条此前**只有 e2e 覆盖**（`web-records` / `web-search-race` / `web-filter-consistency`），而竞态在浏览器里
只能靠人为延迟制造，很不稳；同时 App.vue 已无处可长，任何 UI 增量都会撞门禁。

## 决策

### D1 抽出真正的组合式函数（不是「纯工厂」）

`useRecordsQuery(deps)` 返回 refs + computeds + 动作，本身就是响应式状态机：

```ts
const records = useRecordsQuery({
  activeStore,
  stores,
  error, // 由 App 持有/共享的 refs（含错误横幅这条共用通道）
  fetchRecords: (q) => api.fetchRecords(q),
  describe: (e) => describeError(e, t),
});
```

- **依赖注入而非直接 import `api`**：单测可以用假 fetch 精确控制「谁先回」；
- `error` 由 App 注入而不是内部新建：记录取数失败与 `/health` 失败共用同一条错误横幅（既有行为）；
- 防抖定时器用 **`onScopeDispose`** 清理（而不是 `onUnmounted`）：后者在独立 `effectScope`（单测）里只会
  告警，导致测试不敢用真实作用域；
- 页大小常量导出一份 `RECORDS_PAGE_SIZE`，模板的 `:limit` 与 `@prev/@next/@last` 计算全部改用它——原先是
  模块内 `PAGE_SIZE`，抽走后必须保持单一事实源。

App.vue 只留接线与视图层职责（顶栏/主题/语言/侧栏/详情浮层/导出/快捷键），并给返回的名字起**模板既有别名**
（`hasFilter: hasRecordFilter` 等），模板一个字都没改。

### D2 单测钉竞态与边界（7 例）

`apps/extension/tests/unit/web/web-records-query.spec.ts`：

| 用例                     | 钉住的行为                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------- |
| 取数成功后填表           | 查询串带 `store/limit/offset`；`filteredTotal` 反映服务端 total                     |
| **慢的旧响应后到被丢弃** | 切库后第二次 refresh 先回、第一次后回：表格仍是新库数据，`loading` 不会被旧请求撤销 |
| **偏移越界回退**         | 第 2 页请求返回「只剩 3 条」→ 自动回退 offset 0 再取一次                            |
| 总数恰为整页             | `canNext=false` / `pageCount=1`，多一条才出现第 2 页                                |
| 失败且无行               | `unavailable=true`（不得把取不到显示成没有）                                        |
| hasFilter / clearFilters | 状态与搜索清空后 `hasFilter=false`                                                  |
| 搜索防抖                 | 250ms 后才生效，且取首尾空白                                                        |

**bite**：把 `if (!ticket.isCurrent()) return;` 删掉 → 竞态用例立即红（其余 6 例仍绿），证明该断言真的
依赖过期响应防护，而不是碰巧通过。

### D3 刻意不做

- **不**顺手把「导出」也搬进组合式函数：导出是独立命令（下载 + toast），与筛选/分页无共享状态，
  搬进去只会让 `useRecordsQuery` 变成一个杂货铺。
- **不**把 `App.vue` 顶栏/侧栏再拆组件：本轮目标是把「贴着门禁」这条风险消掉，不是重构整个壳；拆分壳组件
  需要新的视觉回归覆盖（布局像素级），成本远高于收益。
- **不**改任何用户可见行为：模板零改动、查询串字段不变、分页语义不变（e2e 31 例全绿为证）。

## 验证

| 项                     | 结果                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `App.vue`              | **598 → 502 行（−96）**，`size:check` PASS（≤600，基线存量 0）                                                                            |
| 新单测                 | ✅ **7 passed**（含 2 个竞态/回退用例）                                                                                                   |
| bite（删过期响应检查） | ✅ 1 failed / 6 passed（红在竞态用例）                                                                                                    |
| 记录相关 web e2e       | ✅ **31 passed（63.2s）**：records / filter-consistency / search-race / api-failures / pagination / bundle-budget / empty-states / export |
| 全量 web e2e           | ✅ **156 passed（8.2m）**（首跑有 1 例 webkit 抖动，见 D4）                                                                               |
| 全量门禁               | ✅ type-check 0 / unit 3708 / 18 门禁 ALL PASS / build 0 / web:build 0                                                                    |

### D4 顺手修掉一处 webkit 抖动（同轮的 e2e 全量发现的）

首跑全量时 `web-ui-cross-browser` 的 webkit 分支红在「Escape 后抽屉应消失」：

```text
expect(locator).toBeHidden() failed — Locator: .mv-drawer / Expected hidden / Received visible (5000ms)
```

单跑该 spec **4 passed（1.3m）**、全量复跑 **156 passed**，判定为负载抖动而非功能回归
（与同一 helper 里「打开抽屉要 15s」的既有记录同源：WebKit 退场过渡 + 三引擎并行下的主线程调度）。

处理方式与既有先例一致：**放宽等待上限、不改判据**——`toBeHidden({ timeout: 10_000 })` 并写明
「正常负载约 300ms 完成，判据仍是必须消失」。改后单跑 **4 passed（1.3m）**。

## 风险与剩余

1. 组合式函数通过 `deps.error` 写外部 ref，属于「受控外泄」；若将来要让它自己管错误，需要同时改三处调用
   （记录取数 / health 失败 / 导出）——文档与类型注释已写清。
2. `RECORDS_PAGE_SIZE` 与 server 的 `limit` 上限（500）无耦合校验；当前 50 远低于上限，无需断言。
3. `App.vue` 仍有 502 行：真正的下一步是把它拆成「记录视图 / 顶栏 / 侧栏」三个组件，但如 D3 所述需要
   布局回归覆盖，留给专门的一轮。
