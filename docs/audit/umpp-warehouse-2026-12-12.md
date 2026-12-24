# umpp 报告 — Web/Server 数据仓库全链路（2026-12-12）

> 目标（用户原话）：「继续自我迭代完成 app/web 与 backend 的全链路真实业务 code 以及调试联调以及各类功能特性和更加强大的表结构以及 sqlite 适配；自动 umpp umreview 全面闭环」。
> 本文是 umpp 的交付报告；umreview 见 `docs/audit/umreview-warehouse-2026-12-12.md`。全部变更**未提交**，等待人工审查。

## 1. 问题定义

`apps/server` 在上一轮已从 `node:http` 手写路由迁到 Fastify 5 + zod（ADR-118），但分析业务只到「端点存在」：

- `/api/warehouse/*` 没有响应契约、没有端点测试，EventLog 的边界行为未被钉住；
- 分析口径散落在 SQL（`watched`、均分、四档状态、平台分母）且 media 检索把海报塞进 `url`；
- SQLite 只有 v11 schema，列表/检索的 `ORDER BY updatedAt` 没有索引；
- web 没有消费分析面的界面，分析能力对用户不可见；
- 首屏 gzip 棘轮（74 KiB）与新增三语文案冲突，不能靠放宽预算解决。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | `packages/contracts/src/api-warehouse.ts`：请求 + **响应** zod schema（Overview / SearchHit / FlowEvent） | ADR-118 D2；zod 单一权威 |
| 分析 | `apps/server/src/warehouse/analytics.ts`：口径收口（status=2 / rating>0 / 固定四档 / 平台分母=关联数），media `url=null` + `posterUrl` 分离，稳定排序 | ADR-119 |
| 底座 | schema v12：media 四条与列表 ORDER BY 同键序的索引 + 派生表逐表 `updatedAt` 索引；`EXPLAIN QUERY PLAN` 验证 | ADR-119 |
| 测试 | warehouse 端点、flow/EventLog、governance（token/限流/安全头）、config 新 env 边界；web 端 api/presentation/locales 单测 | 行为变更 → 覆盖 |
| Web | 新视图 `apps/web/src/warehouse/`（概览 6 卡、类型/状态/平台分布、跨实体检索、事件、错误重试、三语）；App 导航/持久化/深链接 | ADR-118/119/120 |
| 首屏 | 视图级词典 `registerMessages`，仓库 60+ 键不进主词典；首屏 73.7 KiB ≤ 74.0 KiB | ADR-111/120 |
| 文档 | ADR-118 落地记录、ADR-119、ADR-120、AGENTS、CHANGELOG、local-stack-guide、web-ui README/QUALITY | 文档同步 |

## 3. 变更文件（分组）

- server：`app.ts`、`config.ts`、`main.ts`、`routes.ts`（改兼容 barrel）、`routes/{deps,index,system,records,media,marks,warehouse,static}.ts`、`plugins/{security,observability,governance,transport,error-handler}.ts`、`flow/{registry,events,flows}.ts`、`warehouse/analytics.ts`
- contracts/DB：`packages/contracts/src/api-warehouse.ts`、`packages/database/src/migrations.ts`
- web：`App.vue`、`i18n.ts`、`view.ts`、`index.html`、`locales/{zh-CN,zh-TW,en}.ts`（只留 `nav.warehouse`）、`warehouse/{WarehouseView.vue,api.ts,presentation.ts,locales.ts,warehouse.css}`、`packages/web-ui/src/input/Input.vue`（aria-describedby）
- 测试：`server-api-warehouse.spec.ts`、`server-flow.spec.ts`、`server-governance.spec.ts`、`web-warehouse-{api,presentation,locales}.spec.ts`、`migrations.spec.ts`、`web-records.spec.ts`、`web-ui-axe.spec.ts`、`web-warehouse.spec.ts`、`repo-invariants.spec.ts`、`web-i18n-usage.spec.ts`、`web-locales.spec.ts`、`web-view.spec.ts`、`server-config-edges.spec.ts`
- 文档：`AGENTS.md`、`CHANGELOG.md`、`docs/local-stack-guide.md`、`packages/web-ui/QUALITY.md`、`packages/web-ui/README.md`、`docs/adr/ADR-118…`（回填）、`ADR-119…`、`ADR-120…`

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | 契约 + 分析口径 + 端点/flow/governance 测试 | server 单测 174/174（新增 25 例）；`api-warehouse` 响应 schema 在测试中 safeParse |
| W2 | schema v12 + EXPLAIN + 旧库升级 | `migrations.spec` v12 用例；**真库副本 v4 → v12**：media 4 索引 + 15 张派生表 `updatedAt` 索引全部生成，数据不动 |
| W3 | Web 视图 + 三语 + 深链接 + 错误态 | `web-warehouse.spec` 2 例（含 390/320 reflow）；axe 仓库扫描 5 状态 0 serious/critical |
| W4 | 收口：预算/词典/守卫/文档 | 首屏预算 3/3；视图词典单测 4/4；i18n 使用守卫 + QUALITY 登记更新 |
| W5 | 全量回归 | 单元 **3802/3802**；Web e2e **165/165**；UI probes **28/28 / 1085 断言**；扩展 e2e smoke **11/11**；构建 + bundle ratchet 通过；15 道静态门禁全绿 |

## 5. 风险与剩余工作

- [已登记] `http.ts` 的 `readJsonBody` / `sendJson` / `markHeadOnly` / `isHeadOnly` 是迁移后无消费方的旧胶水；审查宪章禁止审查期自动删代码，留待独立清理波次。
- [已登记] `routes/media.ts` 的列表 stats SQL 与 warehouse overview 有同口径重复；下次触碰时抽共享查询。
- [已登记] 分析口径不含 FTS5/汇总表（ADR-119 D3 给出重评条件）。
- 初次 WAL/大库性能未做压测；本地单用户规模下以 `EXPLAIN` 与 3800 例回归为准。

## 6. 提交状态

未提交（`git status` 全部为本轮范围；无自动 commit/push/tag）。需要提交时移交 umcommit，并按人工确认协议展示变更清单 + 提交消息。

## ⚠️ 状态: COMPLETED
