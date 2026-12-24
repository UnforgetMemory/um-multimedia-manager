# ADR-135 孤儿标注关联清理

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-129（只读审计）、ADR-032（mark_links）
- 范围：`packages/contracts/src/api-warehouse.ts`、`apps/server/src/warehouse/audit.ts`、`apps/server/src/routes/warehouse.ts`、`apps/web/src/warehouse/WarehouseAudit.vue`

## 背景

ADR-129 审计会点名 `mark_links` 孤儿（mark 或 media 已不存在），但只读；用户看到问题没有修复入口。孤儿通常来自历史直接 SQL/中途失败；删除它们不影响任何有效标注/媒体。

## 决策

### D1 端点与语义

`POST /api/warehouse/audit/cleanup`：

- body `{ confirm: true }`（字面量 true，缺省/其他 → 400），防止误触；
- 单事务删除 `mark_links` 中 mark/media 已不存在的行；
- 返回 `{ deletedMarkLinks }`；仅 >0 时发 `audit.cleanup` 事件；
- **只删孤儿 mark_links**，不碰 media、provider links、marks 定义；有效关联必须保留。

### D2 UI

- 审计结果 `marks.orphanLinks > 0` 时显示「清理孤儿关联」；
- `UiConfirmDialog`（danger）展示将删除数量；确认后调用、toast 计数、自动重跑审计；
- 无孤儿时不显示按钮；审计 hint 从「不修复」改为「孤儿标注关联可显式清理」。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 自动清理 | 删除是破坏性；必须人工确认 |
| 清理缺标题/缺 link/越界 | 需要业务判断/默认值，不是孤儿 |
| 清理 provider 孤儿 link | 审计未统计；先只做已点名问题 |
| 物理 `VACUUM` | 与逻辑清理无关；需要单独维护窗口 |

## 影响

- 新增 POST 端点 + UI 按钮/确认；无 schema 变更。
- 审计从纯只读变为「只读 + 显式清理」；默认行为不变。
- `flow_event` 记录清理动作（>0 时），审计的事件计数会增长。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 清理 | server spec：插 ghost mark_link → audit 1 → cleanup `{confirm:true}` 删除 1 → audit 0；有效关联仍 1 |
| 确认 | `{}` → 400 |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |
