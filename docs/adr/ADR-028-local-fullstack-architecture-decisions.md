# ADR-028 本地全栈架构基线（Phase 3 四项决策）

- 状态：accepted
- 日期：2026-10-09
- 决策者：用户（回复「执行决策」，批准推荐组合）
- 依据：`docs/architecture/phase3-decision-brief.md`（含全部备选与权衡）；审计 `docs/audit/phase0-monorepo-audit-2026-10-09.md` §7/§8/§10；隔离 PoC（`.um.agents/tmp/sqlite-poc/`、`.um.agents/tmp/nuxt-{poc,control}/`）
- 前置：Phase 1（W1–W5，仓库级全量台账绿）、Phase 2（workspace 隔离守卫）

## 背景

计划书 §14 Phase 3 要求在动 Phase 4+ 之前确认：后端执行模型 / SQLite 驱动 / 校验库 / （审计追加的）数据权威源。四者构成 Phase 4–9 的架构基线；证据面（审计 + 两个隔离实验）已备并呈现为决策简报。

## 决策

### D1 数据权威源 = **扩展权威 + Server 只读镜像起步**

- 选择：扩展 IndexedDB 保持**唯一权威**；新增推送链路（扩展 → `localhost` API，复用 WebDAV gen-2 序列化/哈希代际语义整包或增量推送）→ server SQLite 落镜像；Web / MCP 第一期**只读**（展示/搜索/推荐）。
- 未采纳：B（Server 权威 + 扩展采集端：IDB→SQLite 一次性迁移 + 离线 outbox，用户数据面大动作）；C（双副本可写 + 同步协议：与 WebDAV 语义叠加，复杂度最高）—— **C 定为目标态升级路径**，非起点。
- 理由：用户数据面**零迁移**（仅新增副本）；扩展独立可用性的既有承诺不被打破；与「审计先行、渐进」一致且不封死升级路径。
- 代价/风险：镜像滞后（展示型场景可接受）；Web 编辑能力延后；需定义镜像新鲜度呈现。
- 重访条件：Web 端写需求成立、或镜像滞后被证明不可接受 ⇒ 评估升级 C（写回与冲突语义独立设计，并与 WebDAV「逐记录较新者胜」统一语义）。
- **P5-2 细化（2026-10-09）**：推送链路落地为 **JSON 记录推送**（`POST /api/ingest/records`，载荷 = store 名 + StoreRecord 快照数组；契约 `packages/contracts/src/api.ts`，zod 校验）。**不把 ZIP/manifest/哈希代际语义搬进 server**——那是备份格式（ADR-027 域）的职责；server 保持薄（校验 + upsert 落镜像），播种与增量走**同一条** ingest 路径，ZIP 语义仍完全归扩展侧数据集管线。此细化仅替换 D1 括注里「整包/复用 gen-2 语义」的**容器层**，记录快照本身的序列化语义不变。**P5-2b 补注**：ingest 提供两模式——`upsert`（默认，增量分批 ≤1000，不删键）/ `sync`（该 store 权威全集，**单请求整包 ≤50k**、删缺失键、内容未变不递增 recordVersion；删除即由此传播——sync 天然不可分页，分批会在批间互相删除）。

### D2 后端形态 = **独立 Node API + Vite SPA**

- 选择：独立 Node API 服务（自建路由/校验；D1 下 server 极薄 = ingest + 只读 API）+ 独立 Vite SPA 前端。
- 未采纳：Nuxt 4 一体化（Nitro 兼 API）。
- 理由：① D1 的薄服务形态放大了自建轻量 API 的优势；② **不把 Vue 放进 Node 运行时**——同时绕开 ADR-026 记录的「Node/CJS 侧 RC 不自洽」风险面与本仓 Nuxt 实验暴露的 SSR-manifest 未解问题；③ 本地单用户无 SSR 需求；④ 技术栈与仓库既有（Node 24/TS 6/Vite 8）一致。
- 证据：Nuxt 双组对照实验（`.um.agents/tmp/nuxt-control/control-run.log`）——RC 组与 stock 3.5 组**均可安装/构建、API 路由均通**，但 SSR 页面**同病 500**（产物缺 client manifest；`nuxt preview` 亦同）⇒ 该失败与 Vue RC 线无关，归因 Nuxt 4.6 产物问题（成因未定）。
- 重访条件：需要一体化 DX 且 SSR-manifest 问题解除；或 Web 端出现强 SSR/SSG 需求。

### D3 SQLite 驱动 = **better-sqlite3 13.x**

- 选择：`better-sqlite3@13`（v13 起 N-API、预编译二进制随包发布；`transaction`/`backup` 一等 API；成熟生态与类型面）。
- 未采纳：`node:sqlite`（内置零依赖；但 Stability 1.2 RC、无事务 helper、生态薄）—— 待其转 stable 后复评，可作零依赖替代。
- 证据：隔离 PoC（50k 记录镜像负载，WAL）——两驱动总耗时同量级（~400ms）且互有胜负（b3 单点读 9.1ms / 索引扫 5.0ms 更快；node:sqlite 插入 156.9ms / merge 16.0ms 更快）；CAS 乐观写与事务回滚原子性**双通过**。

### D4 校验库 = **zod 4.6.5**

- 选择：zod v4（API 边界输入校验）。
- 未采纳：暂缓（沿用手写校验）—— API 边界到来时会被迫补票；且 MCP v2 采用 Standard Schema，同一套 schema 可复用于 Phase 8 的 MCP 输入校验。
- 证据：官方源核验（zod.dev「Zod 4 is stable」；npm latest 4.6.5；MCP TS SDK v2 兼容声明），见审计 §7。

## 影响

- **Phase 4 起点**：领域重设计——`packages/domain` 内演进（内部稳定 ID / externalIds / provenance / Marks / primaryPlatform 见 `docs/architecture/data-model.md`），不触任何存储。
- **Phase 5 起点**：`packages/database`（b3 + 显式 SQL + 版本化迁移）＋ `apps/server`（独立 Node API + zod 边界校验 + loopback 限制）＋ ingest 管线（~~复用 gen-2 ZIP 语义做首次播种~~ → **P5-2 细化为 JSON 记录推送，播种与增量同路径**，见 D1 注）。
- **未决面**：6 项悬置决策中与数据面交叉的三项（`tv::` 行迁移 / `neodbToken` 备份凭据面 / event-bus 死通道）在数据面任何变更时同波裁决；工作树 ~1002 项 Phase 1–2 变更待 umcommit 检查点。

## 证据与约束（复核用）

- 版本基线：`docs/architecture/version-policy.md` §3（新栈位）——本 ADR 落地后，D2/D3/D4 对应行从「待裁决」升为「已核实基线」。
- 依赖规则承接：`docs/architecture/dependency-rules.md` §3 表中第 6/7 条（server/浏览器分离守卫）**已落地（P5-2）**：D2 泛化（包内白名单外的任何 `@umm/*` 引用一律违规，含 server → `@umm/extension`）+ 新增 G 规则（扩展禁引 `@umm/database` / `@umm/server`）；双向夹具钉住（`architecture-guard.spec.ts`）。
