# umpp 报告 — 备份原子导入（2026-12-12，round 16）

> 目标继续：把 ADR-126 的客户端逐条导入下沉为 server 单事务，恢复失败不留下半库。umreview 见 `docs/audit/umreview-atomic-backup-import-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

客户端逐条 `POST /api/media` + `PUT marks`：中途失败会留下部分导入；重跑对带 link 幂等（409 skip），无 link 会重复。备份恢复应尽可能原子。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | `POST /api/media/backup/import` body `MediaBackupResponse`；结果 total/created/skipped/marksCreated | ADR-134 D1 |
| server | flow `media.import`：单 `db.transaction`；marks 按名复用/新建；createMedia + setMediaMarks；link 冲突 skip；事件提交后 | D2 |
| schema 校验 | 备份快照可空字段允许缺席（兼容导出省略 undefined） | D1 |
| Web | `backup-parse.ts` 仅解析；导入一次 POST；删除客户端逐条逻辑 | D3 |
| 测试 | server 原子导入（重建/重复/400）+ parse 2 例；e2e import 仍绿 | 行为变更 |

## 3. 变更文件

- `packages/contracts/src/api-media.ts`（import result + 宽松快照 schema）
- `apps/server/src/flow/flows.ts`、`apps/server/src/routes/media.ts`
- `apps/web/src/warehouse/{api.ts,backup-parse.ts,WarehouseBackupImport.vue}`；删除 `backup-import.ts`
- 测试：`server-api-media-backup-import.spec.ts`、`web-warehouse-backup-parse.spec.ts`；删除客户端 import spec
- 文档：ADR-134、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 原子导入 | server：导出→删主体/标注→导入 created1/marksCreated1；媒体与标注恢复 |
| 重复 | 同备份再次导入 created0/skipped1（link 占用） |
| 坏 body | formatVersion2 → 400 |
| Web | warehouse import e2e：一次 POST 后概览/标注恢复 |
| 全量 | 单元 **3834/3834**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 仍为增量、不覆盖；link 冲突跳过；无 link 条目重复会新增副本（语义未变）。
- 单事务内逐条 create；大备份会持有写事务较久（本地可接受）。
- 不恢复 id/version/sources/lockedAt（重建库语义）。
- 事件在事务提交后扇出；失败不会留假事件。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
