# umreview 报告 — MCP 深度审计（2026-12-15，round 35）

- get_warehouse_audit deep 参数默认 false，true 时只转发 `?deep=1`；zod 输入边界与 server query 一致。
- MCP 无数据库直接依赖、无写工具；structuredContent 保持 HTTP audit 线形。
- MCP 10/10、unit 3835、server 184、Web 174、门禁/build/bundle 通过。全部未提交。
