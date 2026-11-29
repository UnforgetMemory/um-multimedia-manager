# ADR-032 — Marks on Media：服务端权威与 Web 写入（movie demo 范围）

- **状态**：Accepted（2026-10-17；2026-10-16 用户面板裁决 D1-D6 + MD-1~MD-4 实施收口，全门禁绿）
- **决策人**：用户（2026-10-16 面板裁决：Web 完整 CRUD / 双主题等权 / 真实影片海报种子）
- **触发**：用户指令「规划新的后端服务设计，支持 mark 数据的可视化——私人版豆瓣；数据来源 = 扩展自动提取 + 后端手动编辑（支持锁定）；先实现 movie 子模块 demo，尤其 web 显示」
- **关联**：ADR-031（media 主体 / D4 双写者 / D7 行锁）、`marks-design-brief.md`（M1–M5，Proposed 未裁）、`mark-def.ts`（P4 领域定义）、plan §1 / §7.3 / Phase 6、`risks-and-deferred.md` #4

---

## 1. 背景与问题

计划书的产品定义（§1）是「**私人版豆瓣**」：track media records **and user-defined Marks**、poster-wall 浏览。取证结论：

| 面 | 现状 | 证据 |
|---|---|---|
| marks 领域定义 | 已有，**零用户可见形态** | `packages/domain/src/marks/mark-def.ts`；`marks-design-brief.md`（Proposed，§4 四问待裁）；台账 #4 |
| marks 存储/API/UI | **完全不存在** | `packages/database/src/**` 对 marks 命中 0；web 全站零 marks |
| media 地基 | 已落地（W-B~E） | ADR-031：schema v3、CAS、manual/locked 语义、`/api/media` CRUD |
| 数据双源 + 锁定 | media 侧已成立，marks 侧未接 | ADR-031 D4/D7 只覆盖 media 表 |

用户明确「后端的手动编辑」是数据源之一，且 marks 要**可视化**——M-brief 原轨「扩展侧唯一写者、Web 只读」（ADR-028 D1 第一期口径）与本次需求冲突，需重新裁决。

## 2. 决策

### D1 — marks 关联键取 mediaId（主体级）

`mark_links(media_id, mark_id)`，主键 `(mediaId, markId)`，`markId` 建反查索引。M-brief §4 Q2（record.id vs store::key）在 media 世界的同构答案：**「诺兰导演」是关于这部片子，不是关于豆瓣那一行**——平台键随 URL 规则漂移即断链的论据原样成立，主体 id 不漂移。一条 media 挂多个 mark；一个 mark 可反查全部 media。

### D2 — server 为 marks 权威，Web 完整 CRUD（修订 M-brief 只读边界）

沿用 ADR-031 D4 已立的双写者模型：**扩展 = 采集侧写者，server = 编辑侧写者**。marks 的采集侧 = 扩展未来推送（`POST /api/ingest/marks`，M-brief §2.3）；编辑侧 = 本 demo 的 Web CRUD：

- `GET /api/marks`（定义 + 使用计数）、`POST /api/marks`、`PATCH/DELETE /api/marks/{id}`（级联删链接）；
- `PUT /api/media/{id}/marks`（整 set 语义：事务内 diff 增删，未知 markId → 400，media 不存在 → 404）。

M-brief「Web Marks 只读」就此修订为「Web 可写」——与 D4 对 media 的修订同构，不构成新先例。

### D3 — marks 不受 media 行锁限制

D7 行锁（`locked`）冻结的是**采集可覆盖的字段值**；marks 关联是用户组织行为（与 provider link 同口径——身份/组织性关联，非采集观点）。锁定行的打标/解标照常可用；采集路径根本不写 marks（demo 期 marks 无 collected 侧），两类写入无交汇面。

### D4 — demo 范围边界（显式不做）

**做**：schema v4（marks + mark_links）· 仓储 + application ops · contracts 线形 · server HTTP 面 · web 电影模块（海报墙 + 详情 + 编辑 + marks 管理 + 双主题）· 种子数据。

**不做（留 M 轨原样挂起）**：扩展 IDB v16、备份 dataset v3、扩展 options 打标页（M-brief M1/M2/M4）、`POST /api/ingest/marks` 端点——**demo 期无扩展生产者，不建无调用方面**（YAGNI；应用层 ingest 能力随 M3 落地）。M-brief §4 四问中 Q2 由 D1 部分解答，其余三问维持待裁。

### D5 — schema v4（追加，只追加不改写）

`marks`（id/name/color/createdAt）+ `mark_links`（mediaId/markId/createdAt + 反查索引）。存量不搬迁（同 ADR-025/031 裁定）；迁移登记表纪律同 W-B。

### D6 — web 双主题等权设计

light = 「纸感杂志」为底（明亮阅读感、留白、纸面层级），dark = 「影院」适配（暗场沉浸、poster 发光）。两套都达设计级，不等权糊弄。web 此前是裸 CSS vars——demo 引入轻量设计令牌层（色板/间距/圆角/阴影/poster 比例），三语 i18n 同步。

## 3. 后果

**正面**
- 计划书 §1 的「Marks + poster-wall」首次成为用户可见形态；私人豆瓣的电影模块闭环（浏览 → 详情 → 编辑 → 打标 → 筛选）。
- marks 与 media 共享同一把锁/同一套 provenance 叙事，双数据源模型完整可演示。

**代价 / 风险**
- **双权威并存期**：marks 现于 server，未来扩展 IDB（M3）——收敛需显式同步设计，留 M 轨；
- **关联键不可逆**：`(mediaId, markId)` 一旦发布不可改键（同 migrations 纪律）；
- demo 无扩展打标 ⇒ marks 的生产者只有 Web + 种子脚本——M3 前这是已知缺口，非缺陷。

**保持不变的**
- M-brief 的扩展侧四问裁决权归用户，本 ADR 不代为裁定；
- media 表 CAS/行锁/provenance 语义不动（ADR-031 原样）；
- `status`/`rating` 内建语义不被 marks 替代（data-model §3.4 不变量）。

## 4. 波次切分

| 波 | 内容 | 门禁 | 状态 |
|---|---|---|---|
| MD-1 | schema v4 + marks 仓储 + application ops + contracts + 单测 | unit + arch | ✅ 2026-10-17 |
| MD-2 | server marks 端点（CRUD + setMediaMarks）+ media 响应带 marks | server-api.spec | ✅ 2026-10-17 |
| MD-3 | web 电影模块（海报墙/详情/编辑/marks 管理/双主题/三语） | web e2e | ✅ 2026-10-17 |
| MD-4 | 种子脚本（实证海报 URL）+ 本文档状态 + 台账 #4 + 全门禁复跑 | 全绿 | ✅ 2026-10-17 |

**实施注记**：
- 海报来源由 TMDB CDN 替换为 **Wikimedia**（www.themoviedb.org 对非浏览器抓取 403、
  官方 API 需 key，海报路径无法实证；禁臆造）——12 张 URL 逐张 HEAD 实证 200 + image/*；
- 种子脚本 `npm run seed:demo`（apps/server/scripts/seed-movie-demo.ts）幂等：
  元数据走采集线（origin=tmdb）、追踪字段走手工线（manual 盖章），双源叙事与 D2/D4 一致；
- 默认视图 = 「我的电影」（demo 中心）；记录镜像降为第二 tab（web-records e2e 已同步适配）。

## 5. 未决与后续

- M-brief §4 剩余三问（范围顺序 / 备份版本轴 / 扩展打标入口）——M 轨立项时裁决；
- marks 的 ingest 侧（扩展推送）与编辑侧（Web）的合并语义——M3 时按 D4 三态模型扩展定义；
- 派生表 → media 反向同步（ADR-031 §5 未决项）不受本 ADR 影响。
