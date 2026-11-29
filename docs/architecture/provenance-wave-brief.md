# Provenance 波次设计简报（sources 写入器 + 「manual 永不覆盖」生效值解析）

> 状态：**Accepted（P1+P2+P3 全落地，2026-10-10）**。登记处：`risks-and-deferred.md` §12（已收口；含 `linkedIds`/`primaryPlatform` 两条重评触发）。
> 上位：`data-model.md` §3.3（生效值规则）/§7.2（不做字段级历史）；计划书 §7.2。相关：`metadata-sources.ts`（谓词模块）、P4-2b（形状/读边界已落地）。
> 成文初态（2026-10-10 波前复核）：彼时 `sources` 全仓**无写入者**、谓词**零消费者**——本简报即为其接线设计；全程不含任何已发布数据迁移（见 §4 兼容）。

## 1. 目标与非目标

**目标**：落实 §3.3 生效值规则——① 用户手工编辑（扩展 Options）登记 `manual` 来源；② 「manual 永不被采集覆盖」在**写边界**生效；③ 采集保存登记字段来源（source=平台）。

**非目标**：字段级版本历史（计划 §7.2 明示不做）；Marks/标注（独立波次）；UI 改版（web 详情已展示 sources）；adult 三表（`jav_ids` 等辅助库不在本波保护面）。

## 2. 现状（Fact，写边界盘点）

| 写路径 | 形态 | 现状 |
|---|---|---|
| `DB_SYNC_PAGE_RECORD`（内容页保存+跨平台同步） | `RecordService.syncRecord(platform, …)`，**platform 已在 payload** | 记录服务内无 sources 逻辑 |
| `DB_PUT`（Options 编辑 / legacy 内容处理器等） | **盲写**（`handleDbPut` 直 put，无读改写） | 消息不带「写入者身份」 |
| Options `RatingTab.saveRating` | 客户端**读改写**（`dbGet` → `dbPut`，已有 existing） | 手工路径天然可盖章 |
| WebDAV 恢复 / IMPORT_DATA | 快照批量写入 | sources 随快照原样往返（**不重盖、不保护判定**——恢复=整库重建语义） |

## 3. 设计

### D1 写入者身份（origin）与 manual 声明

- **采集身份（origin）**：`DB_PUT.payload` 增可选 `origin?: string`（`Platform.KNOWN` 成员）；**仅采集写路径标注**；`DB_SYNC_PAGE_RECORD` 的 origin = 既有 `payload.platform`（零新增字段）。**缺省 ⇒ 旧行为零旁路**（不读旧值、不保护、不盖章）——分波接入不改变未接路径。
- **manual 声明 = 字段级内联**（防误标关键）：手工编辑（Options）**不传 origin**，而是在所写 `record.sources` 中**内联声明被编辑的字段**（`manualSource(now)`，`manualSource()` 既有唯一构造器）——`RatingTab` 声明 `rating`（评论有输入时加声明 `comment`）；**未编辑但随旧值携带的字段（如 `status`）不得声明**（否则会把未编辑字段误标 manual，冻死其后续采集推进）。
- **语义界定（防歧义）**：`manual` ＝**扩展 Options 手工编辑**；站点页面内的用户动作（如豆瓣页点「看过」）属**采集**（source=平台），按「采集间新盖旧」规则处理——即 manual 保护只护扩展内手工编辑。

### D2 生效值解析（写边界集中）

- 新增纯函数（域层，`packages/domain/src/record/provenance-apply.ts`）：
  `applyProvenance(old | undefined, incoming, origin, now) → merged`（结构型入参，不依赖 contracts；不改写入参）
  - **origin 缺省** ⇒ 原样返回 incoming（今日语义逐字节不变）。
  - **origin 存在**（采集写）：逐 F ∈ {`status`,`rating`,`comment`}（**P1 保护集**；`linkedIds`/`primaryPlatform` 不在此波——各自有专门流程）：
    - `old.sources[F]?.manual === true` ⇒ 保留 `old[F]` 与旧来源登记；
    - 否则 incoming 含 F ⇒ 取 incoming 值并登记 `{ source: origin, at: now }`；incoming 无 F ⇒ 该字段与其登记一并缺省（替换语义不变）。
- 接入点（背景侧）：`handleDbPut`（仅 RECORD_STORES，且 `origin` 非空时读旧值——空串视为缺省）与 `handleDbSyncPageRecord`（origin=platform，在 `StoreRecord.fromSnapshot` 前应用）。读旧值经既有 scheduler（直读，不挂缓存键）。**＋（独立评审补强，2026-10-10，run66 全绿）链接侧写同守**：`RecordService.syncRecord` 规则 3（未看链接平台同步 status/comment）加 `isManuallyOverridden` 门控——manual 字段不参与跨平台同步（主记录侧已由 handler 保护，规则 1 无需重复；规则 2 为新建无旧值、天然无 manual）。

### D3 备份 / 镜像 / 读边界

- 快照含 `sources`：WebDAV 往返、ingest 镜像、web 展示均已通（P4-2b/P6），**不改**；恢复不重盖（D2 只在 `origin` 存在时介入，恢复路径不传 origin）。

## 4. 切片与验证计划

- **P1（核心行为）——✅ 已落地（2026-10-10，run54 全绿；端到端钉子 run63 起）**：域 `applyProvenance` + 纯函数规格（8 例）；`DB_PUT` 接入（record stores + origin 门控，零旁路直通有原引用见证）；`RatingTab` 内联 manual 声明（字段级）；`DB_SYNC_PAGE_RECORD`（origin=platform）接入；规格：a) manual 字段被采集写跳过 ✓ b) 非 manual 字段照常覆盖并盖 source ✓ c) 无 origin ⇒ 逐字节一致（不读旧值、原引用落库）✓ d) 采集间冲突=新盖旧 ✓ e) manual 字段整字段缺失时放回 ✓。handler 级规格 `db-provenance.spec.ts`（5 例）+ domain 规格（8 例）+ **真环境 e2e 钉子 `x116-provenance-manual-pin.spec.ts`**（真 SW + 真消息序列化 + 真 IndexedDB 走 DB_PUT/DB_GET 全链；含「无 origin 旧形态仍替换」负对照）。
- **P2（采集面铺开）——✅ 已落地（2026-10-10，run58 全绿）**：17 处采集写面标注 origin（bangumi / create-detail-handler〔config.platform〕/ neodb / neodb-push×3 / video-overlay〔storeName 去后缀推导〕/ douban detail App.vue×3 / use-cross-platform-sync×7）；行为面由既有全套 e2e 护航（当轮 268 例，现行 270 例）；缺省未标注路径=旧行为零旁路。
- **P3（评估）——✅ 已完成（2026-10-10）**：**两字段均不纳入 P1 保护集**——
  - `linkedIds`：全量写入者（neodb-push / douban 详情摘录合并 / cross-platform-sync）均为「读旧改新」的**合并**语义；整字段 manual 保护在生效时会把**合并结果整体丢弃**（新发现的 imdb/tmdb 链接被吞）。子键级保护（manualLinks 集 + 并集合并）属新语义面、无用户实证需求 ⇒ 不做。**重评触发**：出现「手工改链接被采集覆盖」的实证报告时。
  - `primaryPlatform`：全仓**零写入者**（仅读边界归一校验）⇒ 不存在被覆盖路径，保护无对象。**重评触发**：首个写入器落地（如主平台选择器/元数据管线）时同波评估。
- 兼容：旧记录 `sources=undefined` ⇒ 无 manual 判定 ⇒ 全路径行为同今日；**无需 IDB 版本变更、无数据迁移**。

## 5. 待裁问题（全部为设计内可决项）

> **落态（2026-10-10）**：三问均按推荐值落地（Q1 保护区=status/rating/comment；Q2 origin 粒度=平台 id；Q3 origin 缺省一次性旁路）；P1+P2+P3 与 x116 钉子见 §4。本波至此收口。

- Q1 受保护字段集：建议 `status/rating/comment`（三件为 Options 手工编辑的直接对象；`comment` 若不加，手工备注会被下次采集清空）。
- Q2 origin 粒度：建议平台 id（与 `Platform.KNOWN` 对齐），不含页型/子站。
- Q3 P1 的 DB_PUT 门控：建议 `origin` 缺省一次性旁路（不读旧值）——把 P1 的性能面限制在显式接入路径。

> 落地记录：P1 完成时本简报转 Accepted 并在 §4 勾选；《依赖方向》与 `metadata-sources.ts` 头注同步更新。
