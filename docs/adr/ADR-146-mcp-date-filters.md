# ADR-146 MCP 日期过滤

- 状态：Accepted
- 日期：2026-12-15
- 依据：ADR-131/127/133（MCP media 查询与 Web/API 日期筛选）

MCP `list_media` 增加可选 `year`（精确 1800–2200）与 `decade`（1800–2200 且必须为 10 的倍数）参数，原样转发 server media query；zod/refine 先校验，沿用 SQLite year 范围/精确语义。只读、不触库。

验证：MCP list_media 真实 server 断言 year=2014 与 decade=2010；MCP suite 7/7，单元 3835、server 184、Web 174、门禁/build/bundle 通过。全部未提交。
