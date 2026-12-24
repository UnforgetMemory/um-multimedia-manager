# ADR-131 MCP 数据仓库工具（overview/search/audit/events/backup）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-118（分析面）、ADR-119（索引）、ADR-121（事件）、ADR-125（备份）、ADR-129（审计）
- 范围：`apps/mcp/src/server.ts`

## 背景

MCP 已有 records/media/marks 只读工具，但数据仓库/审计/备份这些 2026-12 新能力没有 AI 消费入口。MCP 是本地只读消费者，与 Web 同走 HTTP 线形；新增工具成本低，可把「全链路」从 UI 扩展到 agent/CLI。

## 决策

新增 5 个只读工具（经 `getJson`，15s 超时，非 2xx → `isError`）：

| 工具 | 端点 | 说明 |
| --- | --- | --- |
| `get_warehouse_overview` | `/api/warehouse/overview` | 规模/分布/活动/高分榜（`{overview}`） |
| `search_warehouse` | `/api/warehouse/search` | q + limit/offset/source；`{hits,hasMore}` |
| `get_warehouse_audit` | `/api/warehouse/audit` | 只读体检 `{audit}` |
| `get_warehouse_events` | `/api/warehouse/events` | `{events,total}`，limit≤50 |
| `export_media_backup` | `/api/media/backup` | `formatVersion/exportedAt/marks/media` |

- 不触数据库、不写文件、不新增网络暴露：仍由用户 MCP 客户端启动 stdio 子进程，HTTP 只回环。
- 输出 schema 用宽松 `recordShape`（真实结构化内容由 HTTP 线形保证）；工具描述明确只读/分页上限。
- 不提供 import/restore/delete 工具：写操作留 Web（确认/冲突/回滚路径已实现）。

## 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| MCP 写工具（导入/删除/编辑） | 破坏性 + 需要确认/并发语义；先维持只读边界 |
| 直接把 backup 写成文件 | MCP 无工作区写入约束；由客户端决定保存 |
| 绕过 HTTP 直查 SQLite | 破坏 server 权威/线形一致性（ADR-028/118） |
| 每工具独立超时/重试 | 统一 15s + `isError` 已够本地只读 |

## 影响

- MCP 工具清单 6 → 11（`list_stores/search_records/get_record` + `list_media/get_media/list_marks` + 5 新工具）。
- 无 schema/HTTP 变更；MCP 测试新增 1 例（overview/search/audit/events/backup）。
- Agent 可读取备份/审计结果，但恢复仍需 Web。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 工具清单 | `mcp-server.spec` 期望 11 个名字 |
| 新工具 | `mcp-warehouse.spec`：overview totalMedia/byRating、search hit、audit v16/ok、events limit、backup formatVersion/media |
| 回归 | MCP 套件 8/8；单元 **3832/3832**；server **184/184**；Web e2e **170/170**；15 门禁绿 |
