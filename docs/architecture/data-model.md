# Data Model — 领域模型设计（Proposed）

> 状态：**Phase 4 工作设计**（ADR-028 已裁决架构基线；本文件设计项随 Phase 4 波次逐步转 Accepted：§3.1 已随 P4-1/P4-2a 落地（值对象 + 持久化/写戳/读边界）；§3.3/§3.5 已随 P4-2b 落地（形状 + 边界；写入器/推导规则随后续波次）；§3.2 已裁决**否决数组升格**——保持 `linkedIds` map，附重评条件）。
> 上位：`docs/architecture/implementation-plan.md` §7；审计 `docs/audit/phase0-monorepo-audit-2026-10-09.md` §4.4/§4.5/§10。
> 现有实现参照：`packages/domain`（StoreRecord / Identity / Platform）、`apps/extension/src/engine/database`（IDB v15）、备份代际轴（gen-1/gen-2）。
> 纪律：本文件**不引入实现**；第 4 节接口为示意形状，最终形态须过契约冻结与迁移测试。

---

## 1. 现状（Fact）

| 概念 | 现状形状 | 证据 |
|---|---|---|
| 记录聚合根 | `StoreRecord`：url / status / rating / comment / updatedAt / linkedIds / schemaVersion / recordVersion（不可变，`toSnapshot()` 序列化） | `packages/domain/src/record/store-record.ts` |
| 身份 | `Identity`：platform × mediaType × providerId → 规范 URL；`storeKey = {type}::{providerId}` | `packages/domain/src/identity/identity.ts` |
| 持久化 | IDB `umm-media-db` v15：12 store（7 平台记录 + 成人三表 + ttl_cache + pt_id_cache）；写侧乐观锁；读侧白名单剥离派生字段 | `apps/extension/src/engine/database/` |
| 跨平台链接 | `linkedIds: { platform → store key }`（弱链接，**不承载作品同一性判定**） | store-record.ts |
| 备份 | gen-1/gen-2 代际识别 + 逐表 meta 声明/自述哈希 + verified 回读 | ADR-027 |

## 2. 计划要求 vs 现状（设计输入，承接审计 §4.4）

| 计划概念（plan §7） | 现状 | 缺口性质 |
|---|---|---|
| 内部稳定 ID（不得以外部队 ID 为唯一身份） | 无 —— 外部 ID 组合**即**主键 | 结构演进 + 键语义重定位 |
| 外部平台标识「引用」 | 外部 ID 就是身份本身 | 降格为引用（可增补、可多源） |
| metadata provenance（字段级来源） | 无（提取结果直接落库） | 新概念 |
| Marks（用户自有标注/分类） | 无；最接近 = status/rating/comment 单值字段 | 新概念（与 status 边界需定义） |
| primary platform（用户选定 ≠ 采集来源） | 无 | 新概念 |
| 本地化标题/描述、artwork | 无（当前不落库元数据正文） | 新概念（Phase 4 评估范围） |

## 3. 概念设计（提案）

### 3.1 内部稳定 ID

| 候选 | 属性 | 成本 |
|---|---|---|
| **UUIDv4**（建议起步） | 128-bit 随机；`crypto.randomUUID()` 浏览器（Chrome 119✓）与 Node 24 均内置 | **零依赖零实现** |
| UUIDv7（RFC 9562） | 前 48-bit 时间有序（利于按创建序扫描/调试） | **需自实现（约 20 行 + 单调性注意事项）或引库**；实测：Node 24.19.0 `crypto.randomUUID({version:7})` **忽略选项、仍返回 v4**（2026-10-09 探针） |
| ULID | 时间有序 + 紧凑 base32 | 引库 |
| 单调整数 | —— | 需中心协调，与「双写/离线可用」目标态冲突，排除 |

- **建议**：UUIDv4 起步；排序/翻页继续以 `updatedAt` 为准（现已在用）。若未来出现「按创建序稳定扫描」的硬需求，再评估 v7（字符串形态同构，升级无破坏性）。
- **生成点**：首次落库时生成并持久化，此后跨平台、跨端不变（双端均可生成 ⇒ 不依赖协调）。**已落地（P4-2a）**：`fresh()` 出生生成 + 写侧补戳（缺则生成、已有合法 id 绝不改写）；读路径不写库（惰性，缺席为合法状态；写侧不触 `updatedAt`，不污染 WebDAV 较新者胜语义）。

### 3.2 外部平台标识（externalIds）——**裁决：保持现 `linkedIds` map，不做数组升格**

- 现形态：`linkedIds: { platform → storeKey }`（storeKey = `{type}::{providerId}`），按 platform 去重合并——**已满足计划 §7.1「外部平台标识为引用而非身份」的语义**。
- **本文件原提案（升格为 `{platform,type,providerId,url}` 数组）经实测后否决（2026-10-09）**：
  - 实测代价：164 处测试引用 / 42 个文件 + ~25 处 src 消费点 + **`linkedIds` 是 gen-2 备份哈希字段集成员**（`hash-utils.ts`，改动即触及哈希代际轴）+ 记录 schemaVersion 迁移轴 bump。
  - 收益仅两项：refs 携带规范 URL（`Identity.create()` 本可按需推导）与显式顺序（现 map 无此需求）。
  - 判据：不成比例（禁令 #1：禁止以大规模重构替代局部修复）；计划要求已满足。
- **重评触发条件**：出现「同平台多引用」或「批量导出需要 refs 直带 URL」的真实需求时再评估；届时按 expand/contract（新增派生字段 → 迁移消费方 → 弃旧）推进，而非一次性替换。
- **键语义重定位的边界澄清**：`{type}::{providerId}` 继续承担「外部索引键 + 主键」；「内部 id 升为存储主键」属 Phase 5 存储重设计。**2026-10-11 实测校正**：SQLite 最终取 `key` 为主键 + `id` 唯一索引（与 IDB 键语义对齐）；且记录不再单表——按「平台×类型」一类型一表（`douban_movie`…，v2 迁移，见 AGENTS 数据层节）。

### 3.3 元数据来源与生效值（provenance）

- **选项 A（建议，轻）**：记录级稀疏 `sources`——仅登记「各字段最后由谁写入」：`{ [field]: { source: <platform|'manual'>, at: ISO } }`；不存全历史。
- 选项 B（重）：字段级版本历史 —— 计划 §7.2 明示不做复杂历史引擎，**不采纳**。
- 生效值规则（待 Phase 4 精确化）：`manual` 永不被采集覆盖；采集间冲突 = 新采集覆盖旧采集并登记来源。
- **已落地（P4-2b）**：`sources` 字段形状 + 读边界校验（浅拷贝冻结；非对象剔除，同 `linkedIds` 口径）。**Provenance P1（2026-10-10）**：manual 标记（Options 编辑内联声明）与「manual 永不覆盖」写边界保护落地（`provenance-apply.ts` → background DB_PUT/DB_SYNC_PAGE_RECORD）；采集侧 source 盖章铺开（P2）随 provenance 波次余项（`provenance-wave-brief.md` §4）。

### 3.4 Marks（用户自有标注）

- 最小模型：**Mark 定义**（`id / name / color? / createdAt`）＋ **关联**（record.id ↔ markId，多对多）。
- 边界：`status`（none/wish/done）与 `rating` 维持为记录的**内建状态语义**（PT 淡化、徽章等契约依赖它们）；Marks 是自由标注层，**不替代也不改写** status。
- 存储：独立于记录行（IDB 侧独立 store；SQLite 侧独立表），避免记录快照膨胀。
- **分阶段（2026-10-09 裁决）**：本波交付**领域定义**（`MarkDef`，`packages/domain/src/marks/mark-def.ts`）；**关联与存储推迟到 Phase 6**（随 Web 管理界面的 Marks 编辑器落地）——无生产者的存储不先建（禁令 #5），届时随波处理：IDB v16（`marks` + `mark_links` 两 store，后者含 `markIds` multiEntry 索引）、BACKUP_STORES 扩表、消息四处同步、数据集格式版本轴评估。
  - 修正（2026-10-09，`marks-design-brief.md` §2.2）：原「首个非 StoreRecord 备份表」表述不实——adult 三表先行；实际泛化点 = **表级签名字段** + dataset 版本轴（拟 v3），落地方案与四问待裁。

### 3.5 primary platform

- 形态：`primaryPlatform?: Provider` 字段（用户选定）。
- 语义线（计划 §7.4）：与「采集来源」「可用平台」「某字段的来源」四者分离、不得折叠为一个 `platform` 字段。
- 未设时：由 externalIds 的推导规则回退（具体规则 Phase 4 定，倾向「最近写入的平台」）。
- **已落地（P4-2b）**：字段 + `withPrimaryPlatform`（用户编辑语义：触碰 `updatedAt`；同值幂等）；读边界仅采纳 `Platform.KNOWN` 成员（经域 `Platform` 归一）。

## 4. 结构草案（示意，非最终）

```ts
// 示意：最终形状须过契约冻结（contract-freeze）与迁移测试后定稿
interface StoreRecordLikeV2 {
  id: string; // §3.1 内部稳定 ID
  kind: MediaTypeId; // movie/tv/music/book/game
  status: number; // 保持现语义（0/1/2；PT 淡化契约）
  rating: number;
  comment?: string;
  updatedAt: string;
  externalIds: Array<{ platform: Provider; type: string; providerId: string; url: string }>;
  sources?: Record<string, { source: string; at: string; manual?: boolean }>; // §3.3
  markIds?: string[]; // §3.4（或关系表承载）
  primaryPlatform?: Provider; // §3.5
  schemaVersion: number;
  recordVersion?: number; // 乐观锁（写侧维护）
}
```

## 5. 迁移力学（**待 Phase 3 裁决收敛**）

- 前置依赖：①数据权威源（`phase3-decision-brief.md` §1）。
  - **①=A（扩展权威，当前推荐起点）**：`id` 在扩展侧**惰性生成**（记录下一次再写入时；读路径不写库）。未触达的旧记录无 id ⇒ 二选一：(a) 显示层读时合成临时标识（不落盘）；(b) 一次性 backfill 波。此选择列入 Phase 4 议程。
  - ①=B/C：需一次性 backfill + 双端一致窗口设计（迁移器经 ZIP 管道，复用 gen 轴）。
- 与既有悬置决策的交叉（必须同波裁决，审计 §10-8）：`tv::` 历史行迁移、`avId` 派生字段去留、`neodbToken` 备份面。
- **备份兼容是硬约束**：键语义变更 ⇒ gen 轴演进（gen-3，触发条件与向后读策略在此登记）；旧备份的可恢复性不得静默破坏（ADR-027 精神：代际识别 + 自愈采纳）。
- 契约冻结必须同波扩展：`contract-freeze.spec.ts` 现冻结消息协议 + IDB v15 schema + `BACKUP_STORES`；模型演进须同步更新该冻结集（先 RED 后实现）。

## 6. 未决问题（并入 Phase 4 议程）

1. `id` 生成时机（惰性 vs backfill）与未 backfill 记录的显示语义。
2. `externalIds` 合并规则终稿（跨平台「同作品」仍为弱链接；是否引入强归一，待真实需求）。
3. `sources` 纳管的 field 键集（建议起步只纳管 title/artwork/评分这类会被采集与手改争议的字段）。
4. Mark 附属属性边界（颜色/排序/分组）与 UI 语义。
5. 备份 gen-3 触发条件与旧代读策略。
6. 本地化标题/描述与 artwork 是否落库（计划 §7.1 列出，但现状为零——范围待 Phase 4 评估）。
