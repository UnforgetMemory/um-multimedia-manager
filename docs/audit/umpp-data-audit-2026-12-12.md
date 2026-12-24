# umpp 报告 — 数据完整性审计（2026-12-12，round 10）

> 目标继续：更强 SQLite 适配 + 可运维的 Web 面。umreview 见 `docs/audit/umreview-data-audit-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

v13–v16 已加触发器/索引，但没有只读体检入口：库是否健康、历史遗留缺标题/缺链接、mark 孤儿、记录表越界、事件 outbox 规模都只能手工 SQL。备份/导入后也缺少「先体检」的 Web 操作。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | `WarehouseAudit`/响应（schema/integrity/media/marks/records/events） | ADR-129 D1 |
| server | `getAudit(db,tables)`：quick_check、固定数量 COUNT/SUM；动态表名白名单 | D1 |
| 路由 | `GET /api/warehouse/audit` 只读 | D1 |
| Web | 数据仓库「完整性审计」按需按钮 + 明细/问题计数（懒加载 chunk） | D2 |
| 测试 | 空库零问题；缺 title/缺 link 点名；e2e 运行审计 | 行为变更 |

## 3. 变更文件

- `packages/contracts/src/api-warehouse.ts`、`apps/server/src/warehouse/audit.ts`、`apps/server/src/routes/warehouse.ts`
- `apps/web/src/warehouse/{api.ts,WarehouseView.vue,WarehouseAudit.vue,locales.ts,warehouse.css}`
- 测试：`server-api-warehouse-audit.spec.ts`、`web-warehouse.spec.ts`
- 文档：ADR-129、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 空库 | schema 16、quick_check ok、media/marks/records/events 全零 |
| 问题点名 | 直插缺 title 主体 + API 建无 link 主体：total2、missingTitle1、missingLinks1；marks 无孤儿 |
| Web | warehouse e2e：运行审计 → 未发现问题、字段含 ok/v16 |
| 全量 | 单元 **3828/3828**；server **184/184**；Web e2e **169/169**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 只读，不自动修复；孤儿关联/缺标题需专用操作或导入修复。
- `quick_check` 不深扫索引；需要时再加 deep/CLI。
- 记录表越界受触发器保护，审计主要覆盖历史库/直写。
- 审计按需触发，未做历史趋势/定时。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
