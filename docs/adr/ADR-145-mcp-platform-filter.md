# ADR-145 MCP 平台过滤

- 状态：Accepted
- 日期：2026-12-15
- 依据：ADR-131（MCP warehouse/media 工具）、ADR-143/144（平台过滤/facets）

MCP `list_media` 新增可选 `platform`（字符串≤64），原样转为 `/api/media?platform=`；只读、沿用 server provider link EXISTS 语义，不直接查库。工具描述与 Web/API 一致，输入 zod 校验先于 HTTP。

验证：MCP server suite 7/7，平台过滤命中 TMDB；单元 3835、server 184、Web e2e 174、门禁/build/bundle 通过。全部未提交。
