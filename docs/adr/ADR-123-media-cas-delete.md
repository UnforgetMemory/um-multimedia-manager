# ADR-123 媒体条目 CAS 删除与级联（DELETE /api/media/{id}）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-031（media 主体/CAS/links）、ADR-032（marks 关联）、`packages/database/src/media-repository.ts`
- 范围：`packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`、`packages/application/src/media-ops.ts`、`apps/server/src/{flow/flows.ts,routes/media.ts}`、`apps/web/src/movies/`

## 背景

media 面已有 create/update/list/detail，但**没有删除**：误建条目、重复导入或废弃条目只能改标记，无法从库里移除；平台关联与标注关联会随之成为孤儿。Web 详情抽屉也只有「编辑」，没有清理路径。

删除是破坏性操作，必须与既有 CAS 语义一致（客户端读到哪版就删哪版），并明确级联范围。

## 决策

### D1 API：`DELETE /api/media/{id}?expectedVersion=N`

| 情况 | 响应 |
| --- | --- |
| 成功 | **204**（无 body） |
| `expectedVersion` 缺失/非法 | 400（zod） |
| 版本不匹配 | 409 `{ error, current }`（current = 服务端完整条目，供重试） |
| 主体不存在 | 404 |

- `expectedVersion` 走 query（DELETE 无 body）；`z.coerce` 与列表 query 同口径。
- 409 的 `current` 复用 `MediaEntryResponse`，web 可直接交给 `ConflictRecovery`。
- 不新增 operationId 幂等键：删除天然幂等（第二次 404），CAS 已防误删；重复点击由 UI 的 `deleting` 闸门兜住。

### D2 级联：同事务删除四类行

`SqliteMediaRepository.deleteById(id, expectedVersion)`：

1. `SELECT recordVersion` → 不存在返回 false；不匹配抛 `MediaVersionConflictError`；
2. `DELETE mark_links WHERE mediaId = ?`（主体消失，打标关系无意义）；
3. `DELETE media_provider_link WHERE mediaId = ?`（释放 `(platform,providerId)` 占用）；
4. `DELETE media_operation WHERE media_id = ?`（幂等键绑定已删主体；保留会让同键重放指向幽灵行）；
5. `DELETE media WHERE id = ? AND COALESCE(recordVersion,0) = ?`。

任一步失败整体回滚；无外键，级联由仓储显式完成（与 link 的显式把关同纪律）。

### D3 Web：详情抽屉删除 + 二次确认

- 查看态 actions 增加 `danger`「删除」按钮；`UiConfirmDialog`（danger tone）展示标题与「平台/标注关联一并移除、不可撤销」后果；
- 确认中 `deleting` 闸门 + `busy-label` 读屏播报；取消不发送请求；
- 成功：父级先登记 `pendingDeleteId`，等抽屉 `close`（after-leave）再移除卡片、`total-1`、刷新 hero 统计、toast「已删除」。**不能立即移除**：立即移除会让 `selected` 变 null、抽屉在离场前卸载，`close` 不触发 → 详情 hash 不清理（实测 e2e 抓到，见下）；
- 409：复用 `ConflictRecovery` 展示服务端现值，用户「加载最新」后可用新版本重试；
- 404：视为已删除（并发/重复点击），本地移除，不把用户卡在幽灵条目上。

### D4 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 软删除/回收站 | 需要 schema 列、查询全量过滤、恢复 UI；先做真删除（本地有备份/导出）。出现误删投诉再立项 |
| 批量删除 | 需要批量 CAS 与部分失败语义；当前单条足够 |
| 删除媒体时同步删派生记录（douban_movie 等） | 派生记录是平台镜像，与 media 主体是两条事实源（ADR-031）；不得跨源级联 |
| 前端本地实现删除（不落 server） | 违反 server 编辑权威；刷新即复活 |

## 影响

- 新增一个 DELETE 端点；`MoviesApi` 接口新增 `deleteMedia`（mock 同步实现）。
- 详情抽屉多一个 danger 按钮与确认框；axe/键盘/target-size 需回归。
- 删除后 provider 标识可复用；marks 定义保留，usageCount 随关联删除归零。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 仓储级联 | `media-repository.spec`：CAS 不匹配不删；正确版本删 media/link/mark_links/media_operation；再次删除 false |
| HTTP 语义 | `server-api-media.spec`：409 current、缺参 400、204、404；mark usageCount 1→0；同 providerId 可重新创建 |
| Web API | `web-movies-api.spec`：`DELETE /api/media/m1?expectedVersion=2` 且 204 空 body 不抛 |
| Web e2e | `web-movies.spec`：取消保留；确认后卡片/统计 2→1、**详情 hash 清理**、server 404、平台标识可复用 |
| 回归 | 单元 **3812/3812**；server 子集 **182/182**；Web e2e **166/166**；type-check/构建/15 门禁见 umpp 报告 |
