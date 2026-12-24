# ADR-147 MCP media facets

- 状态：Accepted
- 日期：2026-12-15
- 依据：ADR-127/144（media facets）、ADR-131（MCP readonly）

新增 MCP 只读工具 `get_media_facets({kind?})`，经 `/api/media/facets` 返回 genres/years/platforms 计数。它不复制 SQL、不触数据库，确保 agent 与 Web/API 全库 facets 口径一致；kind 由 zod enum 校验，空值表示全类型。

验证：MCP suite 10/10，真 server facets 断言题材/年份/平台；单元 3835、server 184、Web e2e 174、门禁/build/bundle 通过。全部未提交。
