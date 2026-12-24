# ADR-141 类型/状态分布下钻

- 状态：Accepted
- 日期：2026-12-14
- 依据：ADR-137/138/139（分布下钻）、ADR-059（服务端筛选）

数据仓库的类型与观看状态分布改用 `UiButton` 下钻。点击类型或状态后，经 `WarehouseView → App → MoviesView` 一次性设置 `kind`/`status` preset，应用后消费清空；复用现有列表查询与筛选语义，不新增 API/schema。拆出 `WarehouseTypeStatus.vue` 控制 WarehouseView 尺寸，按钮可键盘操作且 accessible name 保留可见文本。验证：TV 测试片类型下钻、看过状态下钻均为单卡；全回归 3835 单元、184 server、174 Web e2e 通过。
