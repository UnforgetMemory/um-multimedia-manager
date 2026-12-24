# ADR-144 全库平台 facets

- 状态：Accepted
- 日期：2026-12-15
- 依据：ADR-127/143（facets 与平台下钻）

`GET /api/media/facets?kind=` 响应新增 `platforms`（平台名与主体计数），服务端从 `media_provider_link` 全库聚合；Web 平台下拉优先使用全库 facets，facets 失败/为空时才从已加载 entries 降级。平台 chip 仍可单独清除。

这样长尾平台不会因当前页未加载而消失，且保留 dev mock/短时 API 故障的可操作性。无 schema migration；响应增加字段向后兼容。验证：facets composable/server tests、platform selector e2e、全量 **174/174** Web e2e、单元 **3835/3835**、server **184/184**、门禁/build/bundle 通过。
