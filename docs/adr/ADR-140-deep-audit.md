# ADR-140 深度完整性审计

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-129/135/136（数据审计与清理）

`GET /api/warehouse/audit?deep=1` 使用 `PRAGMA integrity_check`，默认仍为更快的 `quick_check`；`deep=2` 等非法值返回 400。Web 审计面板增加「深度检查」复选框，运行按钮按选项发送查询；结果结构不变。深度检查是显式维护动作，不自动运行。

验证：空库 quick/deep 均 schema v16、integrity ok，非法参数 400；单元 **3835/3835**、server **184/184**、Web e2e **173/173**、门禁/构建/bundle 通过。
