# Marks 存储与关联 — 落地设计简报（待裁决）

- 状态：Proposed（2026-10-09 编写；等待用户对 §4 四问的口径）
- 依据：`docs/architecture/data-model.md` §3.4/§5；ADR-028（D1 扩展权威、Web 第一期只读）；ADR-027（备份代际语义）；`packages/domain/src/marks/mark-def.ts`（P4 已落的领域定义）
- 前置事实：**生产者在位**——`apps/web`（阅读面）与扩展 options 均可承载编辑；`npm run server` 已是完整本地栈；镜像全环（扩展→server→Web）已有 e2e 钉子（x115）

## 1. 范围与不变量

- Marks = **自由标注层**（定义 `id/name/color?/createdAt` + 记录↔标注 多对多）；**不替代也不改写** `status`/`rating`（PT 淡化与徽章契约依赖它们，data-model §3.4）。
- 数据权威 = 扩展 IndexedDB（ADR-028 D1）；server 为镜像（只读 API）；**Web 端 Marks 只读展示**——写入（编辑）在扩展侧，Web 写回属 D1 升级路径 C，**不在本波**。

## 2. 关键设计（拟）

### 2.1 扩展侧存储（IDB v16）

- 新 store：`marks`（key = markId，value = MarkDef 快照）+ `mark_links`（key = **record.id**，value = `{ markIds: string[] }`，`markIds` 建 multiEntry 索引以支持「按标注查记录」）。
- 关联目标刻意取 **`record.id`（内部稳定标识）** 而非 `store::key`：平台键随 URL/canonical 规则可漂移，id 不漂移；**遗留行（无 id）在首次打标时经既有 `withRecordId` 惰性补戳**（读路径不写库，符合 §5 惰性原则）。
- v16 迁移 = 纯增量建表（无 backfill）；**契约冻结先 RED**：`contract-freeze.spec.ts` 的 IDB 版本轴与 `backup-stores` 冻结集同步更新。

### 2.2 备份（WebDAV）纳入 —— 版本轴评估

- `BACKUP_STORES` 追加 `marks` 与 `mark_links` 两键（全局表，非按平台）。
- **修正既有表述**：data-model §3.4 称 marks 是「首个非 StoreRecord 备份表」——**不实**。adult 三表（`jav_ids/usav_ids/sehuatang_ids`）已在 BACKUP_STORES 中走同一 zip/哈希路径。因此 marks 的泛化点是**表级签名字段**，不是「从零建非记录表机制」。
- 拟议哈希口径：表级签名映射——记录表 = `HASH_FIELDS`（现状）；`marks` = `['name','color','createdAt']`；`mark_links` = `['markIds']`。**记录签名代际轴（gen-1/gen-2）不动**——records 的哈希语义无变化 ⇒ **不产生 gen-3**。
- **数据集格式版本 2 → 3**（载荷表集合变化）：旧版读新档 = `VERSION_TOO_NEW` 显式拒绝（fail-closed，现有 `validateDatasetVersion` 已覆盖）；新版读旧档 = 两表缺席视作空 ✓。
- **相邻注记（已核 AdultAvId 实测形状）**：adult 三表已走 `calculateStoreHash`，其签名 = `HASH_FIELDS` 与 `AdultAvId {source,id,url,rating,updatedAt}` 的**交集 = {rating, url}**；其余字段不参与（`updatedAt` 不参与是记录表既定语义——刻意排除造成假失配；`source` 变更实为跨 store 迁移=键变化 ⇒ 已被键序覆盖）。结论：**低危、暂不另波**；marks 落地时顺手把表级签名字段显式化（adult 表登记 `['rating','url']`），使语义从「交集巧合」变为「显式契约」。

### 2.3 镜像（server + 扩展推送）

- SQLite：`marks`（id/name/color/createdAt）+ `mark_links`（record_id/mark_id）两表（schema v2 迁移）。
- **独立端点** `POST /api/ingest/marks`（载荷 `{marks[], links[], mode: 'sync'}`，sync 语义同 records：删缺失、空集清空）——不走 `ingest/records`：其 `recordSnapshotSchema` 必填 url/status/rating，marks 形状不符，强行联合会污染记录线形。
- 读面：`GET /api/marks`（定义全量，小表）+ `GET /api/marks/links`（record_id → markIds）；web 客户端组合。可选 `GET /api/records?markId=` 过滤留待 M5 按需。
- 扩展推送：`runMirrorSync` 现只推 `RECORD_STORES`；扩展为「records 批 + marks 批」两段（失败互不阻断），`LOCAL_SERVER_SYNC` 汇总扩字段。

### 2.4 扩展侧编辑（唯一写入者）

- MVP：options「Marks」子页——定义 CRUD（增删改名/色）+ 按记录键打标/解标（键输入沿用 options 现有 record-input-parser）。
- overlay 卡片角标/详情打标入口**独立后续波**（乘数大：32 页 × 卡片级交互）。

### 2.5 Web 只读展示

- 详情面板追加 marks chips；列表行角标；过滤下拉按 mark（客户端 join `GET /api/marks/links`）。

## 3. 切片与顺序（拟）

| 波 | 内容 | 备注 |
|---|---|---|
| M1 | IDB v16 + freeze/backup-stores 冻结更新 + 领域接线（spec） | 无 UI，先把存储语义钉死 |
| M2 | 备份纳入：表级哈希（含 adult 表显式登记） + dataset v3 + 恢复/自愈路径 + 兼容测试（v2 档 ⇄ v3 档） | 独立可回滚 |
| M3 | 镜像：server schema v2 + `/api/ingest/marks` + 读面 + 推送扩展 + 全环 e2e | 复用 x115 模式 |
| M4 | 扩展 options Marks 子页（定义 CRUD + 打标） | 唯一写入者就位 |
| M5 | Web 只读展示（chips + 过滤） | D1 只读边界内 |

## 4. 需用户裁决（四问）

1. **范围与顺序**：M1–M5 一次排定，还是先 M1–M3（存储/备份/镜像）再视情况续 UI？
2. **关联键**：`mark_links` 关联目标取 `record.id`（遗留行打标时惰性补戳）——确认？（备选 `store::key`：无补戳成本，但 URL 漂移即断链）
3. **备份版本轴**：接受 dataset **v3**（新版读旧档=空表、旧版读新档=fail-closed）+ adult 表哈希修复另波？还是 marks 暂不进备份（本地+镜像），备份纳入推迟？
4. **打标入口 MVP**：仅 options 子页，还是首发就要 overlay 卡片级入口？

## 5. 影响清单（实施时逐项核）

- 扩展：IDB v16（migrate + freeze 先 RED）· `BACKUP_STORES` · 表级哈希（hash-utils 泛化 + 独立 oracle spec）· zip/restore 泛化 · 消息四处同步（+2~3 项）· options 子页 + 两套 i18n · 相关 e2e（备份全链、options 交互）
- server/contracts：schema v2（两表）· `ingest/marks` 契约 + 路由 + spec · 读面 API
- web：`GET /api/marks*` 客户端 + 详情/行 chips + 过滤 + 三语键 + web e2e 新例
- 门禁：全 16 项按既有流程；全量复跑收口（分波自测不算验证）
