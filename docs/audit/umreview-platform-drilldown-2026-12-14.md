# umreview 报告 — 平台分布下钻（2026-12-14，round 26）

- 平台分布使用 `UiButton`，title 含平台名；点击后预置 `platform`，不新增 UI 控件。
- 服务端列表新增 `platform`，SQL 用 `EXISTS` 命中 provider link；无 schema 变更，复用 link 唯一索引。
- 跨视图 preset 合并为单个 `preset-consumed` 事件，避免六个事件维护漂移；MoviesView 保持尺寸门禁。
- 平台 preset 现在在筛选面板显示为可点击清除的 chip；仍没有独立平台下拉，避免重复维护全库平台 facets。
- 全量 Web e2e 首轮 axe 电影墙扫描报 serious 违规；单跑 axe 用例通过、随后全量复跑 174/174 通过，按瞬态记录；平台 chip 仍保留可见文本命名。
- e2e 平台点击 2 卡；全回归 3835 单元、184 server、174 Web e2e、门禁/构建通过。全部未提交。
