# ADR-031 — 内容主体（Media Entity）模型、海报墙与元数据编辑

- **状态**：Accepted（2026-10-19；2026-10-16 面板裁决 D1–D7，W-A…W-G 落地，W-H 挂账）
- **决策人**：用户（2026-10-16 面板裁决）
- **触发**：台账 #10「Web 海报/元数据面｜欠挂功能」动工 + 用户指令「专注于 movie，又有海报墙，movie 元数据编辑，provider key 关联」
- **关联**：ADR-028（D1 只读边界，本次**部分解除**）、plan §7.1 / §11.2、`docs/architecture/risks-and-deferred.md`

---

## 1. 背景与问题

用户要求交付三件事：**海报墙**、**movie 元数据编辑**、**一个内容主体挂多个 provider 标识关联**。

取证结论（三面均**从未进入设计**，非"未完成"）：

| 面 | 现状 | 证据 |
|---|---|---|
| 海报墙 | 不存在。web 仅 5 列 `<table>`，全站零 `<img>` | `apps/web/src/App.vue:243-278`；`apps/web/src/App.vue:3-4` 自述"title/poster 属后续波次" |
| 元数据编辑 | 不存在。详情面板全 `<dt>/<dd>`，API 仅 3 个 GET | `apps/web/src/App.vue:305-358`；`apps/web/src/api.ts:19-23` |
| provider 关联 | 概念不存在。key 是全局单例，与条目零关联 | `packages/database/src/**` 对 `providerKey\|key_id\|credential` 命中 0 |

**根因（三重阻塞）**：

1. **Schema 无元数据列**。DDL 全列：`key/id/url/status/rating/comment/updatedAt/linkedIds/primaryPlatform/sources/schemaVersion/recordVersion`（`packages/database/src/migrations.ts:27-40`）。无 poster/title/year/summary。`StoreRecord` 聚合根同步仅 11 个用户追踪字段（`packages/domain/src/record/store-record.ts:30-75`）。
2. **无主体实体**。现形态是 per-platform 派生表（`<provider>_<type>`，如 `douban_movie`），每表一行 = 一个平台的一条记录；同一部电影在豆瓣/IMDb/TMDB 是三行、三条独立 `MediaId`。`MediaId` 注释明确其语义为"这是同一条记录"、**每行一个**（`packages/domain/src/identity/media-id.ts:8-9, 11`）。唯一的跨平台线索 `linkedIds` 是 `platform → storeKey` 的 JSON blob（`store-record.ts:51`），单向手工维护，不可查询。
3. **写路径被显式冻结**。ADR-028 D1 定 server 为只读镜像，唯一写者=扩展推送；写回属"升级路径 C"未启动（`docs/architecture/risks-and-deferred.md:12`）。台账 #5 记 `packages/application` 应用操作层**未立项**，理由"待真实编排需求出现再建，不建空壳"（`risks-and-deferred.md:14`）——本需求即该"真实编排需求"，欠挂条件已触发。

---

## 2. 决策

### D1 — 引入 media 主体表 + provider 关联表（用户裁决：采纳）

新增两张表，**不动**既有 `<provider>_<type>` 派生表：

```sql
-- 内容主体：内部稳定身份 + 用户可见元数据 + 海报墙查询面
CREATE TABLE media (
  id             TEXT PRIMARY KEY,        -- MediaId（UUIDv4），主体标识
  kind           TEXT NOT NULL,           -- movie / tv / music / ...
  title          TEXT,
  originalTitle  TEXT,
  year           INTEGER,
  summary        TEXT,
  posterUrl      TEXT,                    -- 海报墙主视觉
  backdropUrl    TEXT,
  genres         TEXT NOT NULL DEFAULT '[]',   -- JSON array
  runtime        INTEGER,
  -- provenance（对齐 plan §7.2 四层：原始/规范化/用户修正/生效值）
  sources        TEXT,                    -- 字段级来源，沿用现有 sources 形态
  origin         TEXT,                    -- manual = 用户编辑，禁被采集覆盖
  primaryPlatform TEXT,
  status         INTEGER NOT NULL DEFAULT 0,   -- 主体级状态（见 D3 归属）
  rating         INTEGER NOT NULL DEFAULT 0,
  comment        TEXT,
  locked         INTEGER NOT NULL DEFAULT 0,   -- 行级冻结锁（D7）
  lockedAt       TEXT,                         -- 冻结时间（ISO-8601）
  schemaVersion  INTEGER,
  recordVersion  INTEGER,
  updatedAt      TEXT NOT NULL
);

-- 主体 ↔ provider 标识多对多关联
CREATE TABLE media_provider_link (
  mediaId     TEXT NOT NULL,
  platform    TEXT NOT NULL,              -- Platform.KNOWN 之一
  providerId  TEXT NOT NULL,              -- tt1375666 / 37332784 / ...
  store       TEXT,                       -- 溯源：<provider>_<type> 表名
  storeKey    TEXT,                       -- 溯源：'{type}::{providerId}'
  updatedAt   TEXT NOT NULL,
  PRIMARY KEY (mediaId, platform)
);
CREATE UNIQUE INDEX idx_mpl_provider ON media_provider_link (platform, providerId);
```

**为何与 D1 只读边界并存**：`media` 表是**新事实源**，不与派生表竞争同一行的所有权。派生表保持"平台侧原始镜像"语义，`media` 持"跨平台聚合后的主体视图"。二者通过 `media_provider_link` 的 `(store, storeKey)` 溯源列单向关联，不做双向同步——避免在 1050 项未提交态上叠加双写。

**迁移路径**：新表为**追加**（`migrations.ts` 登记表追加 v3——现表末项为 v2，顺序推进无跳号；只可追加不改写，`migrations.ts:8` 纪律）。存量 `<provider>_<type>` 行**不搬迁**——与 ADR-025 成人三表“存量不搬迁、读侧永久兼容”同一裁定。首波由用户显式触发回填（backfill），回填逻辑与建表解耦。

### D2 — 元数据落 media 表，海报墙直读单表（用户裁决：采纳）

元数据列加在 `media`，**不**往每张 `<provider>_<type>` 重复加。理由：10 个 provider × N 种 type 的派生表会重复同一列定义；海报墙查询退化为单表 + 可选 join，避免 N 表 union。

### D3 — 主体级状态归属：media 持权威，派生表持镜像

`status/rating/comment` 语义上是**用户追踪字段**，现居派生表。主体引入后：
- `media` 表持主体级权威值；
- 派生表保留现值不删除（派生表是平台侧镜像，删除会破坏 ingest 线）；
- 首波**不做**双向同步，只做"派生表 → media"的单向投影（`primaryPlatform` 与主体级状态一致时以主体为准）。
- 冲突时 `media` 胜出，并在 `sources` 记 manual 保护标记（沿用 `applyProvenance` 既有"manual 永不覆盖"边界，`packages/domain/src/record/provenance-apply.ts:29-64`）。

### D4 — 解除 ADR-028 D1 只读边界，server 侧双副本可写 + 冲突合并（用户裁决：采纳）

server 从只读镜像升级为**可写**。这是对 ADR-028 的**修订**，非推翻：D1 的"扩展为唯一写者"降级为"扩展为采集侧写者，server 为编辑侧写者"。

**冲突合并语义（本次新增定义，原 ADR 未覆盖）**：
- 字段级三态：`manual`（用户编辑，永不被采集覆盖）/ `collected`（采集值）/ `absent`。
- 合并规则：manual ⊕ collected → manual 胜；collected ⊕ collected → `updatedAt` 晚者胜；manual ⊕ manual → `updatedAt` 晚者胜。
- `recordVersion` 升格为**真乐观锁**：upsert 加 `WHERE recordVersion = ?` 谓词，冲突返 409（当前仓储无条件 `+1` 且无版本谓词 = last-write-wins，`packages/database/src/record-repository.ts:124-140`）。此为**新语义**，需与既有派生表写入路径区分——派生表维持现行为，media 表启用 CAS。

### D5 — provider 关联仅做标识，不含凭据（用户裁决：采纳）

本波**只做** `media ↔ platform/providerId` 关联。API 凭据（当前唯一为 NeoDB token，全局单例明文存 `chrome.storage.local`，`apps/extension/src/engine/settings/items.ts:127`）**完全不在本波范围**。凭据边界仍挂台账 #11（回环无鉴权），独立立项。

### D6 — 立项 packages/application（欠挂条件已触发）

台账 #5 的“待真实编排需求”条件因本 ADR 成立。按 plan §11.2 管线（`implementation-plan.md:986-1000`）建最小应用操作层：extraction → validation → application op → provenance → persistence。**不建空壳**——首批只放本波真实需要的操作（media upsert / link 维护 / 冲突合并）。

### D7 — 双锁语义：字段级 manual + 行级 locked（用户裁决：采纳）

`packages/contracts/src/api-media.ts` 已按本裁决落线形（2026-10-16）；本 ADR 补录决策正文：

- **字段级锁**（既有机制延伸）：手工编辑过的字段在 `sources[field].manual = true`，采集 ingest 永不覆盖（`applyProvenance` 既有“manual 永不覆盖”边界，`packages/domain/src/record/provenance-apply.ts:29-64`）。
- **行级锁**（本次新增）：`media.locked = true` 时整行字段值冻结——采集 ingest 跳过该行全部字段写入，**链接仍可追加**（provider 关联是身份事实，非用户观点）。`lockedAt` 记录冻结时间。
- 行级锁经 `PATCH /api/media/{id}` 的 `locked` 字段置位/撤销（属手工编辑路径，与字段级 manual 同源）。
- 两层锁的判定都在 **ingest 编排侧**（W-D application 层）执行；存储层只持 `locked`/`lockedAt` 值与 `sources` 登记，不含跳过逻辑。

---

## 3. 后果

**正面**
- 海报墙、元数据编辑、多 provider 关联三面共用地基，一次解锁。
- 主体层使 plan §7.1「不得以外部队 ID 作为唯一身份」首次真正落地。
- 媒体聚合与用户追踪字段分离，海报墙查询复杂度从 N 表 union 降为单表。

**代价 / 风险**
- **双事实源并存期**：派生表与 media 表在一波内不同步，需显式容忍窗口（D3 已定义单向投影）。
- **迁移不可回退**：`migrations.ts` 登记表只可追加，v3 一旦发布即既成事实 → 故动工前必须建 R2/R3 恢复点。
- **CAS 语义仅覆盖 media 表**：派生表仍 last-write-wins，两套并发模型并存是**已知技术债**，须登记。
- **credential 边界未解**：server 仍回环无鉴权，media 表写入无认证（本波不加）。

**保持不变的**
- 派生表 DDL 与 ingest 线**不改**（`migrations.ts:25-44` 原样）。
- ADR-025 成人三表互斥写入语义不受影响。
- 扩展侧 overlay / 判型 / 样式体系不受影响。

---

## 4. 波次切分

| 波 | 内容 | 门禁 |
|---|---|---|
| W-A | 本 ADR + 台账 #10/#5/#3 状态更新 | 文档一致 |
| W-B | schema v3：`media` + `media_provider_link` 建表 + 仓储 CAS | type-check + build |
| W-C | domain：MediaEntity 聚合根 + 冲突合并纯函数 + 单测 | unit |
| W-D | application 首批操作 + provenance 接线 | unit + arch:check |
| W-E | server 读端点（`/api/media` 列表含 poster）+ e2e | server-api.spec + web e2e |
| W-F | web 海报墙（网格 + poster + 筛选） | web e2e |
| W-G | web 元数据编辑表单 + 409 冲突呈现 | web e2e |
| W-H | 回填工具（派生表 → media，幂等） | 幂等复跑验证 |

**落地证据（2026-10-19 核查）**：

- W-B：`packages/database/src/migrations.ts`（v3 `media` + `media_provider_link`）；`packages/database/src/media-repository.ts`（CAS / `MediaVersionConflictError`）；`apps/extension/tests/unit/database/media-repository.spec.ts`。
- W-C：`packages/domain/src/media/{media-entity,media-merge}.ts`；`apps/extension/tests/unit/media/{media-entity,media-merge}.spec.ts`。
- W-D：`packages/application/src/media-ops.ts`（手工 CRUD + `ingestCollected`）；`apps/extension/tests/unit/application/media-ops.spec.ts`；`arch:check` 通过。
- W-E：`apps/server/src/routes.ts`（`GET/POST /api/media`、`GET/PATCH /api/media/{id}`）；`apps/extension/tests/unit/server/server-api-media.spec.ts`。**`POST /api/ingest/media` 未落地**（扩展侧生产者未接入，按“不建无调用方端点”挂 W-H 之后，见 `routes.ts:165`）。
- W-F/W-G：`apps/web/src/movies/`（`MoviesView` / `MovieDetail` / `PosterCard` / `movies.css`）；`apps/web/tests/e2e/web-movies.spec.ts`（12 条，含 409 冲突与双主题）。
- 演示数据：`apps/server/scripts/seed-movie-demo.ts`（12 部影片 + 4 标注，幂等）。
- W-H：**未完成**（回填工具未建，见 §5 未决第 3 条）。

---

## 5. 未决与后续

- 派生表 → media 的**反向**同步（用户在 web 改了主体，派生表要不要跟）—— 本波不做，需独立裁决。
- `linkedIds` JSON blob 与 `media_provider_link` 的**双轨并存期**收敛—— 待主体层稳定后评估废弃 blob。
- 回填的触发方式（自动/手动/扩展推送时顺带）—— W-H 前需定；**W-H 尚未动工**（2026-10-19 核查），当前演示数据仅来自 `seed:demo` 与手工创建。
- 扩展自动提取 → `POST /api/ingest/media` 推送——用户明确划出本波；端点与 `ingestCollected` 的应用层实现已就绪，仅缺路由与生产者。
- `locked` 行锁在 ingest 编排侧的跳过逻辑（D7 末条）—— 依赖 ingest 端点，随扩展推送波次一并落地。
