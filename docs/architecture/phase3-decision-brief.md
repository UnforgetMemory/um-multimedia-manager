# Phase 3 决策简报（四项裁决）

> 状态：**已裁决（2026-10-09）** → 收敛为 `docs/adr/ADR-028-local-fullstack-architecture-decisions.md`；本文件转为历史输入（证据与备选存档）。
> 落盘：2026-10-09（Monorepo Phase 1 收口后）
> 证据来源：`docs/audit/phase0-monorepo-audit-2026-10-09.md` §7/§8/§10 ＋ 隔离 PoC（`.um.agents/tmp/sqlite-poc/poc-output.log`）＋ 官方源核验（2026-10-09）。
> 纪律：本简报**不做决定**；四项均需人工裁决（面板两次未获回答，故以文字固化选项，供随时裁决）。

---

## 0. 为什么四项必须一起看

- 决策链：①数据权威源 →（决定后端做什么）②后端形态 →（决定 ③④ 的落地环境）。③④ 相对独立但同属 Phase 3 的「architecture and version decisions」清单。
- Phase 1 已交付 monorepo 地基（`apps/extension` + `packages/domain` + `packages/contracts`，全量门禁/e2e 绿）；**Phases 4+ 全部停在这四道闸后**。

## 1. 数据权威源（核心未决）

### 1.1 现状事实（审计 §4.4/§4.5，均已实测）

- IndexedDB `umm-media-db` v15（12 store，键 `{type}::{providerId}`）是**唯一副本**；WebDAV 备份是唯一外存；v6 时代「oldVersion<6 删光重建」是可再犯的语义地雷。
- 无 provenance；`linkedIds` 仅做跨平台链接；`tv::` 半孤儿行**刻意未迁移**（6 项悬置决策之一）。
- 备份已有代际轴（gen-1/gen-2）+ 哈希自述 + 逐表 meta —— 是现成的**数据交换管道**。

### 1.2 三形态在本仓的具体迁移力学

**Form A —— 扩展权威 + Server 只读镜像起步（推荐起点）**

- 机制：扩展新增推送链路（后台 → `localhost` API，复用 `provider/webdav` 的序列化/哈希代际语义整包或增量推送）→ server 落 SQLite 镜像；Web/MCP 第一期只读。
- 迁移量：**用户数据面零迁移**；新增「push client（扩展侧）+ ingest（server 侧）」两小块；备份格式与脚本（`data-export/import`、gen-2）可直接复用为初次播种。
- 代价：镜像滞后（可接受，展示型场景）；Web 端编辑能力延后 —— 写回与冲突语义作为独立设计（目标态再升 C）。

**Form B —— Server 权威 + 扩展采集端**

- 机制：IDB→SQLite 一次性迁移（经 ZIP 管道）；扩展所有写入改经本地 server（需离线 outbox 设计）。
- 迁移量：**用户数据面大动作**（含 `tv::`、neodbToken 等悬置项必须同波裁决）；扩展运行前提改变（单机可用的既有承诺被打破，需保持双模式或明示要求）。
- 代价最高：一致性问题、迁移窗口、回滚设计全部前置。

**Form C —— 双副本可写 + 同步协议**

- 机制：A 的全部 ＋ server→扩展写回通道 ＋ 冲突解决（宜与 WebDAV「逐记录较新者胜」统一为一条语义）。
- 定位：**目标态**，建议作为 A 的升级路径而非起点（先建只读价值面，再引入双写复杂度）。

### 1.3 交叉项（裁决时须一并处理，审计 §10-8）

`tv::` 历史行迁移 / `neodbToken` 备份凭据面 / event-bus 死通道 —— 三项涉及用户数据面或对外契约，在数据面任何变更时都需同步裁决。

### 1.4 建议（不改）

**A 起步**：零迁移风险、扩展独立可用性保持、与「审计先行、渐进」一致；升级到 C 的路径不被封死。

## 2. 后端形态

| 判据 | 独立 Node API + Vite SPA（推荐） | Nuxt 4 一体化（Nitro 兼 API） |
|---|---|---|
| Node 24 | 直接支持（仓库现行栈） | Nuxt 4.6.0 engines `^22.22.3 \|\| ^24.15.0 \|\| >=26` ✓ |
| Vue 线 | 与扩展同源可复用知识/工具链 | **依赖 `vue ^3.5.43` 稳定线**；对 3.6 兼容官方未声明（UNVERIFIED）→ 选它即 Web 端与扩展 rc 线分叉 |
| 复杂度 | 自建路由/校验（量小；若①=A 则 server 只需 ingest + 只读 API，复杂度极低） | 一体化 DX，但引入第二套构建链与生态 |
| SSR | 不需要（本地单用户） | 无收益 |

**耦合提示**：①=A 时「独立 API」的优势放大（server 极薄）；①=B/C 时才需要更重的请求生命周期/中间件，但仍不足以必然选 Nuxt。

### 2.1 Nuxt 隔离实验（2026-10-09 实测，两组对照）

> 产物：`.um.agents/tmp/nuxt-poc/`（Vue 3.6.0-rc.9 经 12 项 overrides 单线强制）与 `.um.agents/tmp/nuxt-control/`（Nuxt 自带 Vue 3.5 稳定线）。

| 环节 | RC 组（vue 3.6.0-rc.9） | 对照组（stock vue 3.5） |
|---|---|---|
| 安装 | ✓（override 强制单线，`npm ls` 无 ERESOLVE） | ✓ |
| `nuxt build`（client+server+Nitro） | ✓ 10.3s | ✓ 11.3s |
| Nitro API 路由（`/api/hello`） | ✓ `{"ok":"pong"}` | ✓ |
| **SSR 页面渲染** | **✗ HTTP 500**（`Either manifest or precomputed data must be provided`） | **✗ 同样 500** |

**判读**：SSR 失败**与 Vue RC 线无关**（两组同病，`nuxt preview` 官方预览路径亦同）；产物中缺 client manifest（`find .output -name '*manifest*'` 仅 nuxt runtime 自身一项），成因未定——属本机/最小配置下的 Nuxt 4.6 产物问题，**若选 Nuxt 路线须先专项排查（或换版本/报上游）**。安装-构建面则实证：**RC 栈与 Nuxt 同树可安装、可构建**（此前「官方对 3.6 兼容 UNVERIFIED」的最坏假设未成立）。

**对第 2 节结论的影响**：推荐仍是「独立 Node API + Vite SPA」——它不把 Vue 放进 Node 运行时（同时绕开 ADR-026 记录的 Node/CJS 侧 RC 风险面与本次 manifest 类未知），且与①=A 的薄服务形态相乘收益最大。Nuxt 选项的代价清单追加一条「本机 SSR 产物待排查」。

## 3. SQLite 驱动（PoC 实测，50k 记录镜像负载）

| 指标（ms） | better-sqlite3 13.0.3 | node:sqlite（Node 24.19.0 内置） |
|---|---|---|
| 加载 / 开库建表 | 6.8 / 9.8 | 0.1 / 7 |
| 插入 50k（事务） | 209.9 | 156.9 |
| 单点读 ×2000 / 索引扫 12.5k | **9.1 / 5.0** | 19.3 / 21.5 |
| 批量读 20k / merge upsert 10k | 82.8 / 22.3 | 84.3 / **16.0** |
| CAS 乐观写 / 回滚原子性 | ✓ / ✓ | ✓ / ✓ |

结论：**性能不构成分歧**（全负载均 ~400ms 量级、互有胜负）；分歧在成熟度/生态（b3）vs 零依赖/RC（node:sqlite，Stability 1.2、无事务 helper、类型面薄）。
**建议**：`better-sqlite3` 13.x 为主力；`node:sqlite` 待转 stable 后复评（届时可作零依赖替代）。

## 4. Schema 校验库

- **建议 `zod` 4.6.5**：v4 稳定；MCP v2 官方示例采用（Standard Schema 兼容），Phase 8 的 MCP 输入校验可复用同一套 schema，避免二次选型。
- 备选：暂缓（沿用现有手写校验）—— 会在 API 边界到来时被迫补票。

## 5. 裁决组合 → Phase 4/5 起始面（预告）

**全推荐组合（①A ②独立 ③b3 ④zod）下的起点**：

- Phase 4（领域与应用基础）：内部稳定 ID 值对象、provenance 结构、Marks 语义 —— **全部在 `packages/domain` 内演进，不触任何存储**（与①=A 解耦）。
- Phase 5（本地数据库与后端）：`packages/database`（better-sqlite3 + 版本化迁移）＋ `apps/server`（独立 Node API + zod 边界校验）＋ ingest 管线（复用 gen-2 ZIP 语义做首次播种）＋ 本地访问限制（loopback）。
- 与现状的接口：`IRecordRepository` 端口（domain 已有）→ SQLite 实现；消息契约（contracts）为扩展↔server 的既有 wire 语义参照。

**其余组合差异**：①=B 时 Phase 4 需先做「ID 迁移设计 + 双端一致窗口」，Phase 5 的 ingest 变为一次性迁移器；②=Nuxt 时 Phase 6 的 Web 骨架换成 Nuxt 且 Vue 线锁定 3.5.43。

## 6. 裁决方式

回复任一即可（我将据以落 ADR-028 并开工 Phase 4）：

- 全推荐：「①A ②独立 ③b3 ④zod」或「全部按推荐」；
- 或逐项指定（如「①A ③node:sqlite，其余推荐」）；
- 或「暂缓」：维持挂起，我继续分支无关收尾。

## 7. 其他待你事项（非本四项裁决）

| 事项 | 说明 |
|---|---|
| **提交检查点** | 工作树 ~1002 项 Phase 1–2 变更未提交（含多次全绿台账）；建议先走 umcommit（其自带人工确认面板）。 |
| **6 项悬置决策** | overlay 组件库合并 / CSS 分包减包 / adult-av 索引迁移（v16）/ event-bus 死通道 / neodbToken 备份凭据面 / `tv::` 历史行迁移 —— 其中 3 项与数据面交叉（见 §1.3），裁 ① 时建议一并处理。 |
| **已知残余（登记未清）** | 根 `index.html`（失效脚手架残留）与 `components.json`（aliases 指向旧路径）—— 待某次收口波统一裁决清理。 |
