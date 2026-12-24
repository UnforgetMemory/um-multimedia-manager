# ADR-149 深度审计外键检查

- 状态：Accepted
- 日期：2026-12-15
- 依据：ADR-140（deep integrity_check）、ADR-135/136（孤儿关联）

深度审计 `deep=1` 在 `PRAGMA integrity_check` 外执行 `PRAGMA foreign_key_check`，响应新增 `foreignKeys: {checked, violations}`；默认 quick_check 标记 checked=false，不增加日常延迟。Web/MCP 展示/透传该结果，异常数量计入审计问题数。无 schema migration，保持只读。

验证：空库 quick/deep foreignKeys 0；server audit、MCP deep、unit 3835、server 184、Web 174、门禁/build/bundle 通过。全部未提交。
