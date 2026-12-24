# umpp 报告 — 媒体条目 CAS 删除全链路（2026-12-12，round 4）

> 目标继续：补齐 app/web 与 backend 的 media CRUD 缺口与全链路联调。umreview 见 `docs/audit/umreview-media-cas-delete-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

media 已有 create/update/list/detail，但**没有删除**：误建/重复/废弃条目无法移除，平台关联和标注关联会留孤儿；Web 详情只有编辑。删除是破坏性操作，必须与既有 CAS 语义一致并明确级联边界。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | `DELETE /api/media/{id}?expectedVersion=N`；`deleteMediaQuerySchema`；204/400/404/409 | ADR-123 D1 |
| 仓储 | `deleteById` 同事务：CAS 校验 → 删 mark_links/provider_link/media_operation/media | ADR-123 D2 |
| 应用/flow | `deleteMedia` + `media.delete` flow + `media.deleted` 事件 | 与服务流一致 |
| 路由 | 204 成功、409 携 current、404/400 | wire 稳定 |
| Web | 详情 danger「删除」+ UiConfirmDialog + 409 ConflictRecovery + 404 视为已删；父级等抽屉 close 再移除 | ADR-123 D3 |
| 测试 | 仓储级联/CAS、HTTP 语义/mark usageCount/link 释放、web API 204、e2e 删除 | 行为变更 |

## 3. 变更文件

- 契约/DB/应用：`packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`、`packages/application/src/media-ops.ts`
- server：`apps/server/src/flow/flows.ts`、`apps/server/src/routes/media.ts`
- web：`apps/web/src/movies/{api.ts,mock.ts,MovieDetail.vue,MoviesView.vue}`、三语 `locales/`
- 测试：`media-repository.spec`、`server-api-media.spec`、`web-movies-api.spec`、`web-movies.spec`、`server-api-fixtures.ts`
- 文档：`docs/adr/ADR-123-media-cas-delete.md`、AGENTS、CHANGELOG、QUALITY

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | 仓储删除/CAS/级联 | `media-repository.spec`：错版不删；正确版删四类行；再次删 false |
| W2 | HTTP + 应用/flow | `server-api-media.spec`：409 current、缺参 400、204、404；mark usage 1→0；provider link 释放可复用 |
| W3 | Web API/UI | `web-movies-api.spec` DELETE query + 204 空 body；`web-movies.spec` 取消/确认/卡片/统计/hash/404 |
| W4 | 全量回归 | 单元 **3812/3812**；server **182/182**；Web e2e **166/166**；type-check/构建/15 门禁绿 |
| W5 | 审查修正 | e2e 抓到删除后 hash 未清（父级过早移除导致 after-leave 不触发）→ pendingDeleteId 等 close 后移除；重跑 11/11 + 全量 e2e |

## 5. 风险与剩余

- 真删除无回收站：误删依赖本地备份/导出恢复；软删除需 schema/查询过滤，另立项。
- 删除接口无 operationId 幂等键：第二次 404 已幂等；CAS 防误删。
- 删除不级联派生记录表（平台镜像与 media 主体是两条事实源，ADR-031）。
- 批量删除/媒体导入导出未做。

## 6. 提交状态

未提交；需要时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
