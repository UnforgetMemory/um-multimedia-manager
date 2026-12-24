# umreview 报告 — 媒体条目 CAS 删除（2026-12-12，round 4）

> 基准：HEAD 仍 2478119；审查 media 删除全链路（contracts/DB/application/flow/route/web/e2e）。**全部变更未提交**。

## 1. 变更范围

- contracts/DB/应用：`api-media.ts`（delete query）、`media-repository.ts`（`deleteById`）、`media-ops.ts`
- server：`flow/flows.ts`（`media.delete`）、`routes/media.ts`（DELETE）
- web：`movies/{api.ts,mock.ts,MovieDetail.vue,MoviesView.vue}`、三语 locales
- 测试：`media-repository.spec`、`server-api-media-delete.spec`、`server-api-media.spec`、`web-movies-api.spec`、`web-movies-delete.spec`、`web-movies.spec`、`web-movies-harness.ts`、fixtures
- 文档：ADR-123、AGENTS、CHANGELOG、QUALITY

## 2. 审查发现

### 已修复（e2e 抓到，RED→GREEN）

**[Medium][Correctness] 删除成功后父级立即移除条目 → 抽屉离场前卸载 → 详情 hash 不清理**
- Impact：用户按删除后 URL 仍停在 `#media=<已删 id>`；刷新会打开 404 深链接（且 `close` 事件不触发）。
- Evidence：删除 e2e 新增 `window.location.hash === ''` 断言后 RED（poll 5s 仍非空）；根因是 `onDeleted` 立即 `entries = filter(...)`，`selected` 变 null（未完成 hydrate 时尤甚），`MovieDetail` 在 `after-leave` 前被卸载，`@close="closeDetail()"` 不执行。
- Recommendation（已执行）：父级只登记 `pendingDeleteId`，等抽屉 `@close`（after-leave）再 `closeDetail()` + 移除卡片 + 修正 total + 刷新 stats + toast；e2e 断言 hash 清理通过。

**[Low][Test] e2e API 直连使用带尾斜杠的 `booted.base` + `/api/...` → 双斜杠落静态 SPA**
- Impact：测试误把 `//api/media/...` 拿到 200 HTML，误判删除未生效（产品本身正确）。
- Evidence：`booted.base = http://127.0.0.1:port/`；`fetch(`${base}/api/media`)` → 静态回落 `<!doctype html>`。
- Recommendation（已执行）：API 直连用 `http://127.0.0.1:${serverPort}`（无尾斜杠），页面继续用 base。

**[Low][Gate] 新增用例后两个测试文件超过 600 行尺寸门禁**
- Impact：`size:check` 红（media spec 625 / web-movies 632）。
- Evidence：gate 输出；拆分后通过。
- Recommendation（已执行）：`server-api-media-delete.spec.ts` + `web-movies-delete.spec.ts` + 共享 `web-movies-harness.ts`。

### 未修复（非阻断，记录待裁）

**[Optional][Concurrency] 外部进程并发更新时，CAS 删除可能 404 而非 409**
- Impact：`SELECT version` 后行被外部连接更新，`DELETE ... AND version=?` changes=0 → 返回 false → 路由 404；同进程 Fastify 同步事务不会交错。
- Evidence：`deleteById` 的最终 DELETE 谓词；无「失败后再查存在性」分支。
- Recommendation：若未来支持多进程写，改为 changes=0 时重读并抛 `MediaVersionConflictError`。

**[Optional][Product] 无软删除/回收站**
- Impact：误删只能靠本地备份/导出恢复。
- Evidence：ADR-123 D4 已裁决；未加 deletedAt。
- Recommendation：出现真实误删需求再立项（schema + 全量查询过滤 + 恢复 UI）。

**[Optional][Data] `media_operation` 幂等行随主体删除**
- Impact：删除后同 operationId 的旧重放不再与幽灵主体冲突；符合预期，但审计历史丢失。
- Evidence：`DELETE FROM media_operation WHERE media_id=?`。
- Recommendation：无需改；如需审计应另建不可变操作日志。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `packages/contracts/src/api-media.ts` | 已检查；无异常 | delete query zod；coerce/边界；与 update expectedVersion 同口径 |
| `packages/database/src/media-repository.ts` | 已检查；Optional（外部并发） | CAS + 四表级联同事务；`COALESCE(recordVersion,0)` 兜历史 null |
| `packages/application/src/media-ops.ts` | 已检查；无异常 | 薄委托；返回 boolean 供路由 404 |
| `apps/server/src/flow/flows.ts` | 已检查；无异常 | `media.delete` 注册；成功后 `media.deleted` 事件；失败不扇出 |
| `apps/server/src/routes/media.ts` | 已检查；无异常 | 204/400/409 current/404；错误翻译复用 |
| `apps/web/src/movies/api.ts` | 已检查；无异常 | 204 空 body 返回 void；409 仍抛 MediaConflictError |
| `apps/web/src/movies/mock.ts` | 已检查；无异常 | dev mock 同步实现删除/CAS/404 |
| `apps/web/src/movies/MovieDetail.vue` | 已检查；无异常 | 删除按钮/二次确认；409 conflict；404 视为已删；焦点/关闭闸门不变 |
| `apps/web/src/movies/MoviesView.vue` | 已检查；**发现并修复 Medium** | pendingDeleteId + onDetailClose；立即移除导致 hash 残留已修 |
| `apps/web/src/locales/{zh-CN,zh-TW,en}.ts` | 已检查；无异常 | 7 键三语一致；en ASCII |
| `apps/extension/tests/unit/database/media-repository.spec.ts` | 已检查；无异常 | 级联/CAS/幂等 false |
| `apps/extension/tests/unit/server/server-api-media-delete.spec.ts` | 已检查；无异常 | 409 current/400/204/404；usageCount/link 释放 |
| `apps/extension/tests/unit/server/server-api-media.spec.ts` | 已检查；拆分后 ≤600 | 原有用例不动；delete 移出 |
| `apps/extension/tests/helpers/server-api-fixtures.ts` | 已检查；无异常 | deleteMedia helper query 编码 |
| `apps/extension/tests/unit/web/web-movies-api.spec.ts` | 已检查；无异常 | DELETE query/204 空 body/index 校正 |
| `apps/web/tests/e2e/web-movies-delete.spec.ts` | 已检查；无异常 | 取消/确认/卡片/统计/hash/404/平台释放 |
| `apps/web/tests/e2e/web-movies-harness.ts` | 已检查；无异常 | boot/seed/定位器抽出；无副作用收缩 |
| `apps/web/tests/e2e/web-movies.spec.ts` | 已检查；拆分后 ≤600 | 原用例全绿 |
| `docs/adr/ADR-123-media-cas-delete.md` | 已检查；无异常 | D1–D4、hash 修复、验证数字 |
| AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | v14 基础 + delete 行/计数 3812 |

## 4. 清洁 / 私货 / gitignore

- 未删除应用代码或测试（仅按门禁拆分 spec）。
- 无遗留端口（仅 DSH 7796）；临时库由 e2e teardown 清理。
- 无新增敏感信息；删除接口只在本机回环（默认无鉴权，与服务既有边界一致）。
- gitignore 覆盖不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3812 passed**（1.1m） |
| server 子集 | **182 passed**（12.3s） |
| Web e2e | **166 passed**（8.9m；含删除 hash 断言） |
| 构建 / 15 门禁 | 全部 exit 0（size 拆分后） |
| 删除 e2e 单跑 | 1/1（hash 清理） |
| 真库升级 | v4→v14 既有索引/触发器保留（round 3 证据） |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| DELETE 契约 | media CAS 语义 | route → flow → application → repo | 204/400/404/409 各路径有测试 |
| `deleteById` 级联 | media/marks/link 数据模型 | mark usageCount、provider link 释放、幂等表 | 同事务；HTTP 侧断言 usage 1→0/同 providerId 可复用 |
| Web 删除状态机 | 详情 selected/detached/close 生命周期 | MoviesView 列表/total/stats/hash/toast | pendingDeleteId 修复 hash 残留；e2e 证明 |
| 测试拆分 | size 门禁 | server/web spec + shared harness | 两个 625/632 行文件降至 ≤600；全量复跑 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 发现 hash 残留 / 测试双斜杠 / size 超标 | e2e RED→GREEN；size 修复 |
| R2 | R1 修改后 | pendingDeleteId + 拆分 | 删除 e2e 1/1；web-movies 11/11；server 13/13 |
| R3 | R2 拆分后 | 全量回归 | unit 3812；server 182；web e2e 166；15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
