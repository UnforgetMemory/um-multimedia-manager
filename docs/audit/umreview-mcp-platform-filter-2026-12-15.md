# umreview 报告 — MCP 平台过滤（2026-12-15，round 33）

- `list_media` platform 参数可选、≤64、zod 校验；空值不发 query，非空转发 platform。
- 不触数据库/文件，不新增写权限；structuredContent 仍沿用 HTTP 线形。
- MCP 工具 suite 7/7，平台过滤用真 server/InMemory 验证；全量回归基线 3835 unit、184 server、174 Web e2e、15 门禁/build/bundle 通过。全部未提交。
