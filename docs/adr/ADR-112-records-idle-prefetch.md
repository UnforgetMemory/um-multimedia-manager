# ADR-112: 记录视图空闲预取（不进入首屏预算）

- **日期**: 2026-12-02
- **状态**: Accepted（`requestIdleCallback` 预取 RecordsView chunk；initial JS 不变）
- **前置**: ADR-098（记录视图按需加载）、ADR-111（首屏预算棘轮）
- **范围**: `apps/web/src/App.vue`

## 问题

ADR-098 把 `RecordsView` 改为按需加载后，首屏 raw 从 306 → 283.6 KB。
代价是第一次切到「记录」tab 要等一个约 20.6 KB 的 chunk 下载/解析（本地应用通常 <50ms，
但慢盘/冷缓存下可感知）。

## 修法

首屏挂载完成后，在**空闲时预取**同一个动态 import：

```ts
function prefetchRecordsView(): void {
  if (view.value === 'records') return;
  void import('./records/RecordsView.vue');
}
```

调度策略：

- 支持 `requestIdleCallback` → `{ timeout: 2000 }`，避免一直没空闲；
- Firefox/WebKit 不支持 → `setTimeout(..., 1500)`。

关键点：

- 预取的是**已存在的动态 chunk**，不把代码推回入口；initial JS 预算不受影响；
- 已在记录视图时不重复预取；
- 失败无副作用（动态 import 的 rejection 不影响 UI；下次切换会重试）。

## 验证

| 项                                               | 结果                                                  |
| ------------------------------------------------ | ----------------------------------------------------- |
| `web-bundle-budget.spec`                         | ✅ 3 passed（initialRaw 283.6 / 286；gzip 72.3 / 74） |
| `web-records.spec`                               | ✅ 9 passed                                           |
| `type-check` / `web:build`                       | ✅ 通过                                               |
| `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §85                                            |

### e2e 证据（轮 80 补）

- `web-records.spec` 在 `page.goto` **之前**挂 `waitForResponse(/\/RecordsView-.*\.js/)`，
  等首屏壳出现后、切 tab **之前**断言该响应已到达；
- `web-bundle-budget.spec` 显式断言首屏引用列表不含 `RecordsView-*`，防止将来被推回入口；
- **bite**：注释掉调度代码 → `waitForResponse` 20s 超时 **1 failed**；恢复后 **1 passed**；
- 全量 Web e2e（161 用例）在预取开启后 **161/161 passed（8.7m）**，确认额外请求不干扰路由 mock / 时序。

### 预算收紧（轮 89）

实测 JS gzip **103.8 KB**、首屏 raw **283.6 KB** / gzip **72.3 KB** 后，把预算从
`120 / 76 / 290` 收紧到 **`112 / 74 / 286`**；`web-bundle-budget.spec` 3 passed，
余量约 8.2 / 1.7 / 2.4 KB。

## 边界

- 预取发生在首屏之后，不改变 LCP/CLS；
- 不使用 `import()` 的 `.then` 处理错误——失败时静默，切 tab 时正常重试；
- 预取只针对记录视图；电影视图是默认入口，已在首屏。
