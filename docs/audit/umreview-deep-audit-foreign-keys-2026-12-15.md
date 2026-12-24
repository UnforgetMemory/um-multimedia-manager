# umreview 报告 — 深审外键检查（2026-12-15，round 38）

- 默认 quick_check 响应 foreignKeys checked=false；deep=1 执行 integrity_check + foreign_key_check。
- `foreignKeys.violations` 纳入 WarehouseAudit 问题计数；MCP structuredContent 透传。
- server audit/MCP targeted 4/4；全量 unit 3835、server 184、Web 174、15 门禁/build/bundle 通过。全部未提交。
