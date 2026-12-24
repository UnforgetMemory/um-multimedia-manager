# umreview 报告 — 记录表值域触发器与检索分页（2026-12-12，round 3）

> 基准：HEAD 仍 2478119；审查本轮 v14/分页改动（含上一轮未提交底座的交互面）。**全部变更未提交**。

## 1. 变更范围

- schema/数据库：`packages/database/src/migrations.ts`、`migrations.spec`、`web-records.spec`
- contracts：`packages/contracts/src/api-warehouse.ts`
- server：`warehouse/analytics.ts`、`routes/warehouse.ts`、`server-api-warehouse.spec`
- web：`warehouse/{api.ts,WarehouseView.vue,locales.ts,warehouse.css}`、`web-warehouse-api.spec`、`web-warehouse-locales.spec`、`web-warehouse.spec`
- 文档：ADR-122、AGENTS、CHANGELOG、QUALITY

## 2. 审查发现

本轮无 Critical / High；未发现需要修复的产品缺陷。以下为检查中确认的边界项：

**[Optional][Performance] `apps/server/src/warehouse/analytics.ts:174` — 深 offset 每来源取 offset+limit+1 行**
- Impact：offset=10000 时每个来源读 10101 行；本地单用户可接受，但不是无限可伸缩。
- Evidence：契约上限 offset 10000、limit 100，`fetchLimit = offset + limit + 1`；跨 15 张派生表。
- Recommendation：数据量增长后改 keyset/游标；当前不引入。

**[Optional][Data] 存量派生表越界 status/rating 不会被 v14 扫描**
- Impact：这类行在被更新 status/rating 时会被触发器拒绝；与 v13 media 同口径。
- Evidence：v14 `up` 只建触发器，不 SELECT 存量；ADR-122 D1 已注明。
- Recommendation：上线前跑一次审计 SQL（`SELECT ... WHERE status NOT BETWEEN 0 AND 3 OR rating NOT BETWEEN 0 AND 10`）再修数据；本轮未加 CLI。

**[Optional][Contract] search 响应新增必填 `hasMore`**
- Impact：内部 web 已同步；若外部消费者严格解析旧形状会受影响（本仓无其他消费者）。
- Evidence：`warehouseSearchResponseSchema` 增加字段；`web-warehouse-api.spec` 更新分页参数。
- Recommendation：无；MCP 未接该端点。

**[FYI][Test] 新增分页 e2e 通过 12 条种子数据验证 hasMore**
- Impact：无；确认 `offset` 与前端 `hits.length` 口径一致。
- Evidence：`web-warehouse.spec` 10 → 12、按钮消失；server spec 5 条分页逐页 keys。
- Recommendation：无。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `packages/database/src/migrations.ts` | 已检查；无异常 | v14 只建触发器；新表 DDL 注入；`IF NOT EXISTS` 幂等；识别列集合防误伤 |
| `packages/contracts/src/api-warehouse.ts` | 已检查；无异常 | offset/source 约束；hasMore 必填；source 枚举 |
| `apps/server/src/warehouse/analytics.ts` | 已检查；Optional（深 offset） | 每来源 offset+limit+1；媒体/记录来源过滤；UNION 内层 `key` 决胜；合并切片正确 |
| `apps/server/src/routes/warehouse.ts` | 已检查；无异常 | 透传 offset/source；zod 失败 400 |
| `apps/web/src/warehouse/api.ts` | 已检查；无异常 | 默认 limit 30 不落参；offset>0/source≠all 才落参 |
| `apps/web/src/warehouse/WarehouseView.vue` | 已检查；无异常 | 每页 10；请求代号；loadMore 失败保留结果；空态/重置复位；hasMore 按钮 |
| `apps/web/src/warehouse/locales.ts` | 已检查；无异常 | more/hint 三语；en ASCII；无管道误用 |
| `apps/web/src/warehouse/warehouse.css` | 已检查；无异常 | `.wh-more` 仅布局，无字面字号/断点 |
| `apps/extension/tests/unit/database/migrations.spec.ts` | 已检查；无异常 | v14 存量/新表/值域/数据保留 |
| `apps/extension/tests/unit/server/server-api-warehouse.spec.ts` | 已检查；无异常 | 分页 keys/hasMore/source/非法参数 |
| `apps/extension/tests/unit/web/web-warehouse-api.spec.ts` | 已检查；无异常 | q/limit/offset/source 查询串 |
| `apps/extension/tests/unit/web/web-warehouse-locales.spec.ts` | 已检查；无异常 | 新键占位符/键集 |
| `apps/web/tests/e2e/web-warehouse.spec.ts` | 已检查；无异常 | 15 条种子、stats 15、12 条分页 10→12；原链路保留 |
| `apps/web/tests/e2e/web-records.spec.ts` | 已检查；无异常 | schema v14 文案 |
| `docs/adr/ADR-122-…` | 已检查；无异常 | D1–D4/验证与实现一致；存量行边界已写明 |
| `AGENTS.md` / `CHANGELOG.md` / `QUALITY.md` | 已检查；无异常 | v14/分页/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 未删除测试/生产代码；无遗留端口（仅 DSH 7796）；测试产物与临时库 ignore。
- 新代码无 `eval`/`innerHTML`/`document.write`/`child_process`；SQL 全参数化；动态表名白名单 + 触发器名由白名单表名派生。
- gitignore 覆盖不变：sqlite/dist/test-results/.um.agents/tmp。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3810 passed**（1.0m） |
| server 子集 | **181 passed**（13.1s） |
| Web e2e | **165 passed**（8.9m） |
| 构建 / 15 门禁 | 通过 |
| 真库升级 | v4 → v14：15 张派生表两触发器齐全、missing=[]、media 12 行保留 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| v14 触发器 | 域 Status/Rating 值域 | 全部派生表写入（API/直写）→ migrations 测试 | 合法边界通过、越界拒绝；新表即带 |
| search offset/source/hasMore | ADR-122 D2 | route → analytics → web api → view → e2e | 分页 keys/hasMore 一致；来源过滤生效 |
| 内层 key 决胜 | 分页正确性 | 派生表 UNION → 合并排序 | 同刻行不再随机丢失 |
| Web 加载更多 | 契约 hasMore | api/view/三语/e2e | 10→12 且按钮消失；请求代号防旧响应 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 无产品缺陷；记录 Optional 边界 | 目标测试 30/30 |
| R2 | R1 后 | 全量回归 | unit 3810；server 181；web e2e 165；15 门禁 |
| 终态 | — | 无代码修改（文档/注释） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
