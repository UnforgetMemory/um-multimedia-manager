# ADR-137 年份分布点击 → 电影墙预置筛选

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-118/119（数据仓库）、ADR-127/132/133（年份筛选）
- 范围：`apps/web/src/{App.vue,warehouse/WarehouseInsights.vue,warehouse/WarehouseView.vue,movies/MoviesView.vue}`

## 背景

数据仓库的年份分布只是只读条形统计；看到「2014 年 1 部」后要回电影墙再手选年份。年份筛选/排序已具备，缺的是两视图之间的直达。

## 决策

### D1 交互链

1. `WarehouseInsights` 年份行改为 `<button>`（`aria-label` = 「按 {year} 年筛选电影墙」），点击发 `filter-year(year)`；
2. `WarehouseView` 透传 `filter-year`；
3. `App` 持有一次性 `movieYearPreset`，设置后 `setView('movies')`；
4. `MoviesView` 新增 `yearPreset` prop + `year-preset-consumed` emit：挂载/收到值时调 `onYear(String(year))`，然后通知父级清空，重复点击同一年仍可触发；
5. 年份筛选走既有服务端 `year=` 与列表重取，不新增请求契约。

### D2 可访问性

- 整行是原生 `button`，键盘可 Tab/Enter；`aria-label` 含年份与目的，读屏不依赖颜色/位置；
- 焦点环用 `--ui-brand`；行内布局/CSS 保持（`.wh-bar-row` 仍是 `li`，按钮撑满）；
- 其他分布（评分/题材/类型/状态/平台）本轮不点击，避免暗示不可用交互。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| URL hash 存过滤条件 | 需要序列化/历史/回退策略；当前一次性 preset 更小 |
| 同时支持题材/评分点击 | 需要多条件 preset 与提示「已应用筛选」；先年份验证闭环 |
| 点击后直接打开详情 | 年份对应多条，打开列表更合理 |
| 在 warehouse 内嵌电影墙 | 两视图状态/尺寸复杂度高；保持切换 |

## 影响

- 年份行从只读统计变为筛选入口；App 新增一次性跨视图状态。
- 无 API/schema 变更；无首屏增长（warehouse/movies 均为现有 chunk）。
- 没有预设时行为不变；预置应用后 filters 与其他筛选可叠加（当前只设 year，其他保持默认）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| e2e | `web-warehouse.spec` 新增：年份分布点 2014 → 电影墙 1 张「星际穿越」卡 |
| 键盘/语义 | 年份行是原生 button + aria-label；焦点环 `--ui-brand` |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **171/171**；15 门禁/构建/bundle 绿 |
