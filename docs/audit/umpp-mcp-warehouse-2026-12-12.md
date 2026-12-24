# umpp 报告 — MCP 数据仓库工具（2026-12-12，round 13）

> 目标继续：把 round 6–10 的只读能力接到 agent/CLI 消费面（MCP），不新增写面。umreview 见 `docs/audit/umreview-mcp-warehouse-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

MCP 只有 records/media/marks 工具；数据仓库 overview/search/audit/events 与备份导出没有 AI 入口。MCP 与 Web 同走 HTTP 只读线形，新增工具成本低。

## 2. 工程规格

| 工具 | 端点 | 输出 |
| --- | --- | --- |
| `get_warehouse_overview` | `/api/warehouse/overview` | `{overview}` |
| `search_warehouse` | `/api/warehouse/search` | `{hits,hasMore}`；q/limit/offset/source |
| `get_warehouse_audit` | `/api/warehouse/audit` | `{audit}` |
| `get_warehouse_events` | `/api/warehouse/events` | `{events,total}`；limit≤50 |
| `export_media_backup` | `/api/media/backup` | formatVersion/exportedAt/marks/media |

- 全部经 `getJson`（15s 超时、非 2xx→`isError`）；不触数据库、不写文件。
- 工具清单 6→11；输出 schema 宽松 `recordShape`，真实形状由 HTTP 线形保证。

## 3. 变更文件

- `apps/mcp/src/server.ts`、`apps/extension/tests/unit/mcp/mcp-server.spec.ts`（工具清单）、`mcp-stdio.spec.ts`（stdio 清单）
- 新增 `mcp-warehouse.spec.ts`；ADR-131、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 工具清单 | InMemory + stdio 两处断言 11 个工具 |
| 新工具 | overview totalMedia/byRating；search hit；audit v16/ok；events limit；backup formatVersion/media |
| 系统 | 单元 **3832/3832**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 只读，无导入/删除/编辑工具；写操作仍走 Web（确认/冲突/回滚）。
- MCP 输出 schema 宽松，消费方以 HTTP 线形为准；未做逐字段 schema。
- 备份可能大（全媒体库），MCP 客户端自行决定保存。
- 鉴权仍为 stdio + 回环 HTTP，无远程暴露。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
