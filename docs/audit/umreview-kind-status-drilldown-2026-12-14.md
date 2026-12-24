# umreview 报告 — 类型/状态分布下钻（2026-12-14，round 24）

- 类型/状态行使用原生 `UiButton`，title 与可见文本一致；未引入 `div role=button`。
- `WarehouseTypeStatus.vue` 抽取真实职责，WarehouseView 维持尺寸门禁；App preset 在 MoviesView 应用后消费，重复点击可触发。
- provider/题材/评分/年份既有下钻不变；无 API/schema 变更。
- 目标 e2e 1/1 通过；全量单元、server、Web e2e、静态门禁、构建待本轮最终复跑。全部未提交。
