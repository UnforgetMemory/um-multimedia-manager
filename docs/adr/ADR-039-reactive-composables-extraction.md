# ADR-039: 响应式 composable 收口——2-消费方提取规则与两个真实抽取

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「响应式 composables」；输入 = 2026-11-25 只读 composable 审计）
- **前置**: ADR-026（分层重写）、ADR-035（SPA 单入口）、ADR-038（同轮 web 性能）
- **范围**: `apps/extension/src/feature/composables/`、`apps/web/src/movies/`、对应单测；不改消息协议/DB/UI 文案

## 背景（实测）

1. **composable 层已健康**：仓库现有 composable（extension 5 个 + Douban 6 个 + web-ui 3 个 + apps/web 8 个工厂函数）**全部有单测**，`orphan:check` 基线只有 Douban `config.ts`。新增抽取必须过「≥2 真实消费方」的 YAGNI 门槛。
2. **真实重复 1**：三个 options 同步页签各自手写「跨标签页 `chrome.storage.onChanged` → 本地 refs + 重入窗口」（`SettingsTab.vue` / `WebDAVTab.vue` / `LocalMirrorTab.vue`，约 95 行重复），当前只有源码文本锁（`x26b` 断言 `syncCount` 字面量），无法行为级验证。
3. **真实重复 2**：`MovieDetail.vue` 与 `CreateMovieDialog.vue` 各写一份「脏快照 + beforeunload 挂/摘 + 卸载清理」（约 35 行），两者都是 `.vue`、零单测，只靠 e2e。
4. **「responsive」的诚实结论**：全仓 **0 个 JS 视口断点消费方**（布局是 CSS-first：13 档断点 + Tailwind + clamp）。既有 `matchMedia` 消费方只有配色方案/动效偏好（VueUse 与内容脚本各一套），无法共享 Vue composable；真正可复用的「响应式」是**元素测量**（`Tabs/SegmentedControl/Table` 3 处重复 RO + measure），但几何被 1045 条探针断言钉住，风险独立成波。

## 决策

### D1 提取门槛：≥2 个真实消费方 + 可行为化测试

单一消费方、纯搬家的「composable」会制造空抽象（YAGNI 禁令 #2）；只有 2+ 消费方且当前测试只能靠源码字面锁时，抽取才同时买到「复用 + 可验证性」。

### D2 `useStorageMirror`（3 消费方）

`apps/extension/src/feature/composables/use-storage-mirror.ts`

```ts
useStorageMirror({
  keys: readonly string[],
  apply(changes): void,          // 各页签的逐字段赋值逻辑留在调用方
  start?(): void | Promise<void> // 挂载时先装载（完成后才 attach，防竞态回写）
}): { syncing(): boolean }
```

拥有：监听器挂/摘（**同一函数引用**，防泄漏）、`area !== 'local'` 过滤、key 过滤、重入计数 + `await nextTick()` 收尾（echo 不覆盖本地编辑）。消费方：`SettingsTab` / `WebDAVTab` / `LocalMirrorTab`。`x26b` 从字面锁改为「三页签都委托给 composable + composable 拥有 settle」的行为/结构混合锁；竞态语义由新 spec 覆盖。

### D3 `useUnsavedGuard`（2 消费方）

`apps/web/src/movies/use-unsaved-guard.ts`

```ts
useUnsavedGuard<T>({
  form: T,
  isArmed?(): boolean,   // MovieDetail: 仅编辑态；CreateMovieDialog: 打开态
  baseline?(): T         // 动态基线逃生口（当前消费方用 markClean 重建快照）
}): { isDirty: ComputedRef<boolean>; markClean(): void }
```

拥有：JSON 快照比较（快照用 ref 存，`markClean` 必须让 `isDirty` 失效）、beforeunload 挂/摘、卸载清理；丢弃确认框文案/状态仍留在组件。消费方：`MovieDetail.vue`（582 行，−17）、`CreateMovieDialog.vue`（209 行，−13）。

### D4 守卫与咬合

- 新 spec：`use-storage-mirror.spec.ts`（7 例）/ `web-unsaved-guard.spec.ts`（6 例），覆盖「start 只跑一次且完成后才 attach / 精确摘除 / 非 local 忽略 / 只认登记 key / echo 抑制 / settle 后的新变更照常 / armed=false 永不脏 / 改了又改回=干净 / markClean 重建基线」。
- bite 实证（临时移除再还原、SHA-256 校验一致）：删重入守卫 → echo 用例红（收到 `["alpha","alpha"]`）；删 area 过滤 → 非 local 用例红；删 `removeListener` → 摘除用例红（`removed []`）；删 W2 detach 分支 → 脏→干净用例红（`beforeUnloadWouldBlock` 期望 false 收到 true）。
- 定向回归：`use-storage-mirror` + `x26b` + `web-unsaved-guard` + `options-query-feedback` = **30 passed**。

### D5 刻意不做

- **`useMediaQuery` / `useBreakpoint`**：0 个视口断点消费方；13 档断点唯一事实源在 CSS；extension 已用 VueUse 且有回退守卫——再造一套只会成为第二事实源。
- `useMeasuredElement`（W3）：3 个真实消费方，但几何被探针钉死，需整轮 `web:probes` + `web:e2e` 验证，风险独立成波（本 ADR 登记为下一候选）。
- `useRecordLookup`（W4）：2 消费方（LinkedTab/RatingTab），会改写 `options-query-feedback` 的时序锁，独立成波。
- guarded-fetch 抽象（守卫已抽 `request-guard.ts`，剩余语义分叉）、record 事件订阅助手（~15 行且都已是 composable）、单消费方页面状态机：不抽。

## 验证

| 项 | 结果 |
| --- | --- |
| `npm run type-check`（6 workspace） | ✅ exit 0 |
| 定向单测 30 例 | ✅ passed |
| `lint` / `any:check` / `isolation:check` | ✅ 0 warnings / 0 any / 0 unreleased globals |
| `format:check` / `size:check` / `naming` / `doc` / `arch` | ✅ 全绿（MovieDetail 599→582、CreateMovieDialog 222→209） |
| 全量 `test:unit`（轮次收口 battery） | ✅ 3639 passed / 0 failed |
| bite 4 项 | ✅ 见 D4 |

## 风险

1. W1 行为统一：重入窗口内**第二个重叠**跨标签变更现在被忽略（SettingsTab 旧实现会嵌套应用，另两页签本就 early-return）。窗口只有一个 microtask，未找到用户可见路径；登记为行为差异。
2. `CreateMovieDialog` 的 `isArmed: () => props.open` 依赖「关闭即卸载」的现有挂载方式（`v-if`），顺带修掉了「关闭后 beforeunload 仍 armed」的旧边界。
3. `baseline?` 选项已实现并有行为测试，但两个消费方都走 `markClean`——保留为未来「响应式派生基线」的接缝，不属死代码（有测试直接覆盖）。
