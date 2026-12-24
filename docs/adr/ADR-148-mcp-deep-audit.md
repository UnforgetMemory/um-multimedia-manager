# ADR-148 MCP 深度审计

- 状态：Accepted
- 日期：2026-12-15
- 依据：ADR-140（Web deep audit）、ADR-131/147（MCP readonly tools）

`get_warehouse_audit` 新增 `deep` boolean（默认 false），true 时请求 `/api/warehouse/audit?deep=1`，执行 SQLite integrity_check；不直接触库、不写数据。输出仍为 `{audit}` HTTP 线形，便于 agent 对比 quick/deep 结果。

验证：MCP warehouse 测试 quick/deep 均返回 integrity ok；MCP 10/10、unit 3835、server 184、Web 174、门禁/build/bundle 通过。全部未提交。
