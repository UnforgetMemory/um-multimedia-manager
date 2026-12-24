# ADR-143 平台分布下钻

- 状态：Accepted
- 日期：2026-12-14
- 依据：ADR-141（类型/状态下钻）、ADR-031（provider link）

数据仓库平台分布改为 `UiButton`，点击平台切电影墙并一次性预置 `platform`。列表查询新增 `platform` 参数，仓储用 `EXISTS (SELECT 1 FROM media_provider_link ...)` 过滤；复用现有链接索引，不新增 schema。App 统一用一个 `preset-consumed` 事件清空所有跨视图 preset，减少事件接线。验证：warehouse e2e 点 tmdb 后电影墙 2 卡，类型/状态既有下钻仍绿。

验证证据：单元 **3835/3835**（含 platform SQL 过滤断言）、server **184/184**、Web e2e **174/174**；受影响 warehouse e2e **6/6**；平台 preset 在筛选面板以可清除 chip 显示；15 门禁/构建/bundle 通过。开发 mock 同步支持 `platform` 过滤。
