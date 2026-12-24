# umpp 报告 — 孤儿标注关联清理（2026-12-12，round 17）

> 目标继续：审计点名的孤儿 mark_links 现在可显式清理。umreview 见 `docs/audit/umreview-orphan-mark-link-cleanup-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

ADR-129 审计只读，发现孤儿关联无修复入口；这些行通常来自历史 SQL/中途失败，删除不影响有效标注/媒体。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | cleanup request `{confirm:true}` + `{deletedMarkLinks}` | ADR-135 D1 |
| server | 单事务删除 mark/media 已不存在的 mark_links；>0 发事件 | D1 |
| route | `POST /api/warehouse/audit/cleanup`；非 confirm 400 | D1 |
| UI | 审计有孤儿时显示「清理孤儿关联」；确认框/计数/toast/自动重跑 | D2 |
| 测试 | ghost link → audit 1 → cleanup 1 → audit 0；有效关联保留；`{}` 400 | 行为变更 |

## 3. 变更文件

- `packages/contracts/src/api-warehouse.ts`
- `apps/server/src/warehouse/audit.ts`、`apps/server/src/routes/warehouse.ts`
- `apps/web/src/warehouse/{api.ts,WarehouseAudit.vue,locales.ts,warehouse.css}`
- `server-api-warehouse-audit.spec.ts`
- 文档：ADR-135、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 清理 | ghost link 后 audit orphan 1；cleanup 返回 1；audit 0；有效 mark_link 仍 1 |
| 确认 | `{}` → 400 |
| 事件 | 删除 >0 时 `audit.cleanup` |
| 全量 | 单元 **3835/3835**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 只清 mark_links；不处理缺标题/缺 link/越界；不清理 provider 孤儿 link。
- 需人工确认；无自动清理。
- 删除后不可撤销（无快照）；影响仅孤儿行。
- 无 schema 变更。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
