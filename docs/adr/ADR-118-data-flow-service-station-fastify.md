# ADR-118 数据流转服务站底座：Fastify 化 `apps/server`（技术栈生态 demo）

- 状态：accepted
- 日期：2026-12-08
- 决策者：用户（决策面板四项：Fastify + zod / 范围=数据存储 + 分析搜索 / 全量重写所有端点 / 直接改造 `apps/server`）
- 依据：`docs/adr/ADR-028`（本地全栈基线）、`docs/architecture/data-model.md`、`apps/server/src/*` 现状、决策面板记录
- 前置：ADR-028 D2（独立 Node API + Vite SPA）、D3（better-sqlite3）、D4（zod）

## 背景

[Fact] 当前 `apps/server` 是 `node:http` + 手写路由（`routes.ts` 581 行 if-else）的薄只读镜像：记录权威在扩展 IndexedDB（ADR-028 D1），media/marks 为 server 编辑权威（ADR-031/032）。它已具备 Host 白名单、安全头、体限、超时、压缩/ETag、迁移前备份、完整性检查、幂等 + CAS 等护栏，但缺统一服务流编排、事件/outbox、可插拔业务模块、服务端鉴权限流、仓库/UoW 抽象与分析/搜索能力。

[Fact] 计划书 §1.2 曾规定「不因预期规模引入大框架栈」。本次为**明确需求变更**：要建设面向服务流的可扩展数据仓库中台底座，故放宽该项约束。

用户诉求（Decision）：建设数据流转服务站 `umm-base-server`，支持多并发、安全与性能优化，TypeScript-first Node 栈；本期先交付技术栈生态 demo backend 并对接现有 app/web。决策面板进一步收窄：**本期只做数据存储业务 + 分析/搜索业务**，不迁移数据权威、不做多租户/分布式。

## 决策

### D1 HTTP 核心 = Fastify + zod
- 用 Fastify 替换 `node:http` 手写路由，获得 schema 驱动校验/序列化、插件生态、请求生命周期钩子与内建超时/体限。
- 校验权威仍为 `@umm/contracts` 的 zod schema：路由以 zod 为单一事实源，Fastify 仅承载传输；不引入 TypeBox 第二套 schema 体系。
- 否决 Hono（Node 插件生态薄）、NestJS（重且装饰器风格与薄服务冲突）、保留 node:http（生态 demo 价值弱）。

### D2 落点 = 直接改造 `apps/server`（不新建 workspace 包）
- 在现有包内重构，避免双包并存带来的契约漂移与灰度复杂度。
- 保留对外 wire 契约（路径 / 请求体 / 响应形状）与 `@umm/contracts` 类型不变 ⇒ **现有 web 客户端零改动**即可通过 vite proxy 连新服务。

### D3 范围 = 全量重写所有端点 + 新增数据存储/分析搜索能力
- 重写现有全部端点：`/health`、`/api/server-info`、`POST /api/ingest/records`、`/api/stores`、`/api/records`、`/api/records/{store}/{key}`、`POST /api/ingest/media`、`/api/media/*`（list/detail/create/patch/seasons-audit）、`/api/marks/*`（list/create/patch/delete）、`PUT /api/media/{id}/marks`、静态托管 SPA 回落。
- 新增分析/搜索端点：`GET /api/warehouse/overview`（按 kind/platform/status 聚合）、`GET /api/warehouse/search`（跨实体检索）。
- 保留全部既有安全/可靠性语义（Host 白名单、安全头、体限、超时、ETag、完整性检查、迁移前备份、幂等 CAS、优雅关闭）。

### D4 数据权威不变
- 记录仍以扩展 IndexedDB 为权威、server 为镜像；media/marks 编辑权威不变。本期不迁移权威、不做双写冲突协议（避免范围蔓延）。

### D5 目标分层（Evolution First）
```
接入层   Fastify + 插件(host guard / security headers / access log / rate-limit / error handler / compress / etag / static)
契约层   @umm/contracts（zod 单一权威）
服务流层 Source → Validate → Normalize → Dedupe → Persist → Fanout(outbox events)（可插拔 registry）
业务域   records / media / marks（复用 @umm/application + @umm/database，不重写业务逻辑）
仓库层   保留现有 repository + 预编译语句；新增 flow 编排与受控批量事务
数据底座 SQLite（better-sqlite3，WAL），维度表 + 事实表 + 汇总表；新增分析查询（参数化 SQL）
基础设施 结构化日志 / metrics / 限流 / 安全头 / 体限 / 超时 / LRU / keyset 分页
```

### D6 并发 / 安全 / 性能护栏
- 并发：Fastify 异步 I/O；写路径走受控事务；保留 WAL + busy_timeout；预留 worker-thread offload 接口（本期不启用）。
- 安全：默认仅绑 `127.0.0.1`；写接口可选 service token（env 驱动，未配置时保持本地开放）；rate-limit；Host 白名单防 DNS rebinding；schema 强校验；请求 ID 追踪。
- 性能：压缩 + ETag；查询索引；语句复用；分页 keyset 接口；批量 ingest 单事务。

### D7 兼容性硬约束
- wire 契约不变 ⇒ web 与 MCP 消费方零改动。
- 未配置新 env 时行为与旧 server 等价（默认闭环、无鉴权、无限流）。

## 影响

- `apps/server/package.json` 新增 fastify 及少量 `@fastify/*` 插件依赖；`src/` 结构重组为 `plugins/`、`routes/`、`flow/`、`warehouse/`、`concurrency/`。
- `docs/architecture/*` 与 `AGENTS.md` 的 server 段需同步（本期由 ADR 承载，活文档 updates 属后续波次，不自动提交）。
- 旧行为回归以现有 web e2e / server 单测为准；新增分析/搜索端点补单测。

## 备选（未采纳）

- 新建 `apps/base-server` 并存：用户裁定直接改造，避免双包漂移。
- 权威升级为 server 全写：用户裁定本期只做存储 + 分析搜索，不迁移。
- 全量迁移数据到新 warehouse schema：Evolution First，保留现有表，分析层以查询视图实现。

## 验证

- `npm run type-check -w @umm/server` 通过。
- `npm run server` 启动后 `/health`、既有 `/api/*` 与新增 `/api/warehouse/*` 可用。
- 现有 web（vite proxy 8787）不改代码即可连新服务。

## 落地记录（2026-12-12，Implemented）

ADR-118 的 D1–D7 已全部落地；本轮补齐了分析面契约、治理测试与 web 全链路消费：

| 项 | 证据 |
| --- | --- |
| Fastify + zod 组合根 | `apps/server/src/app.ts`（`createApp` 仍同步返回 `app.server`，兼容既有测试直接 listen）；`npm run type-check -w @umm/server` 通过 |
| wire 兼容回归 | 全量 server 单测 **174/174**（含既有 records/media/marks/static/超时/优雅关闭 + 新增 warehouse/governance/flow）；web 记录视图 e2e 无需改代码 |
| 服务流编排 | `flow/registry`（具名 `Flow<I,O>`）+ `flow/flows`（6 条内置流）+ `flow/events`（**ADR-121 起 SQLite 持久化**；无 DB 的调用方保留有界内存形态）；`server-flow.spec` 钉住未知流拒绝、异步 handler、事件顺序 |
| 接入层护栏 | `plugins/security|observability|governance|transport|error-handler`；`server-governance.spec` 钉住 service token（读写分权）、限流 429 + `retry-after`、安全头 |
| 分析搜索业务 | `/api/warehouse/overview|search|events`；响应形状由 `@umm/contracts/api-warehouse` 的 zod 权威定义；`server-api-warehouse.spec` 钉住聚合口径与检索语义 |
| 数据底座 | schema v12 分析索引（ADR-119）+ v13 `flow_event` 与 media 值域触发器（ADR-121）；`EXPLAIN QUERY PLAN` 证明排序/筛选走索引 |
| Web 消费面 | 数据仓库视图（`apps/web/src/warehouse/`）：概览、分布、近 7 日活动、跨实体检索、事件；2 个 e2e + axe（serious/critical 0）+ 首屏预算 3/3 绿 |

未落地项（刻意）：`concurrency/` worker-thread offload（本期无真实慢查询，D6 只预留接口）；MCP 写工具仍按计划 Phase 8 关闭。
