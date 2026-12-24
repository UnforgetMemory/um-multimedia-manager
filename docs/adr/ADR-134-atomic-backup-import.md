# ADR-134 备份原子导入（POST /api/media/backup/import）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-125/126（导出/增量导入）、ADR-031（link 占用）、ADR-129（审计）
- 范围：`packages/contracts/src/api-media.ts`、`apps/server/src/flow/flows.ts`、`apps/server/src/routes/media.ts`、`apps/web/src/warehouse/`

## 背景

ADR-126 客户端逐条 `POST /api/media` + `PUT marks`：中途失败会留下部分导入；重跑对带 link 条目幂等（409 skip），无 link 条目会重复。本地规模可接受，但不是「恢复」应有的原子性。

## 决策

### D1 端点

`POST /api/media/backup/import`，body = `MediaBackupResponse`（`formatVersion:1` 已由 ADR-125 定义）。

- 请求用 `mediaBackupResponseSchema` 校验（快照的可空字段允许**缺席**，兼容导出时省略 undefined 的行）；
- 响应 `{ total, created, skipped, marksCreated }`；
- 400 坏 body；意外错误整批回滚（不返回部分成功）。

### D2 服务端单事务

Flow `media.import` 在 `ctx.db.transaction` 内：

1. `marks` 按 **name** 复用/新建（新建走 `MarksApplicationService.createMark`，旧 id→新 id 映射）；
2. 每条 media：`createMedia`（手工来源 + links），link 已占用 → `ProviderLinkConflictError` 计 skipped（预期分支，不中止事务）；其他错误抛出回滚整批；
3. `setMediaMarks` 用映射后的 markIds；
4. 事务提交后发 `media.imported` 事件（`created/skipped/marksCreated`）。

语义仍为 **增量、不覆盖**、无 link 条目会新增副本（与 ADR-126 一致）；区别只是原子提交。

### D3 Web

- `backup-parse.ts` 只保留 JSON/形状守卫（不引 zod）；
- `WarehouseBackupImport` 调 `POST /api/media/backup/import`，一次请求；toast 仍显示新增/跳过/失败 0；
- 删除客户端逐条导入逻辑与对应单测；写库路径唯一为 server。

### D4 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 覆盖/更新已有主体 | 需要字段级合并；先安全增量 |
| 客户端事务 | 浏览器无法跨请求回滚 |
| 恢复 id/version/sources | 重建库语义（ADR-126 D2） |
| 服务端写 events 在事务内 | 回滚会留下假事件；提交后扇出 |

## 影响

- 新 POST 端点；无 schema 变更。
- Web 导入从 N 次请求降为 1 次；失败整批回滚。
- 事件新增 `media.imported`；audit 可验证结果。
- `backup-import.ts` 改为 `backup-parse.ts`；单测调整为 parse + server import。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 原子导入 | `server-api-media-backup-import.spec`：导出→删主体/标注→导入 created1/marksCreated1；媒体/标注恢复 |
| 重复 | 同备份再次导入 → created0/skipped1（link 占用） |
| 坏 body | formatVersion 2 → 400 |
| Web | warehouse import e2e 仍绿（一次 POST） |
| 回归 | 单元 **3834/3834**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |
