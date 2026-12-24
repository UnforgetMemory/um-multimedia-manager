# ADR-119 SQLite 分析索引与分析面口径（schema v12）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-118（数据流转服务站 / 分析搜索业务）、ADR-028 D3（better-sqlite3）、`packages/database/src/migrations.ts`
- 范围：`packages/database`（v12 迁移 + 派生表建表 DDL）、`apps/server/src/warehouse/analytics.ts`、`packages/contracts/src/api-warehouse.ts`

## 背景

ADR-118 新增了 `/api/warehouse/overview|search|events` 三个只读端点，但第一版分析层直接在既有表上做全表扫描 + 临时排序：

- 列表/检索的排序是 `updatedAt DESC, id ASC`，筛选维度是 `kind/status/rating`；数据量增长后，每次请求都要扫表并在内存里排序；
- 一类型一表的派生表（`<provider>_<type>`）只有 `status` 与唯一 `id` 索引，`ORDER BY updatedAt` 同样无索引可依；
- 分析口径散落在 SQL 与注释里：`watched` 是否包含 doing、均分分母是否算 0 分、平台分布的分母是主体数还是关联数，都没有契约级钉位。

本期不引入新表/新事实源（Evolution First）：只补索引、收口口径、用契约与测试把边界固定下来。

## 决策

### D1 v12 迁移：分析索引（只加索引，不动数据）

`media` 表新增四条索引，键顺序与真实 SQL 的 `ORDER BY` 完全一致（含 `id` 决胜），让 SQLite 省掉临时排序：

```sql
CREATE INDEX idx_media_updated          ON media (updatedAt DESC, id ASC);
CREATE INDEX idx_media_kind_updated     ON media (kind, updatedAt DESC, id ASC);
CREATE INDEX idx_media_status_updated   ON media (status, updatedAt DESC, id ASC);
CREATE INDEX idx_media_rating_updated   ON media (rating DESC, updatedAt DESC, id ASC);
```

派生记录表（`<provider>_<type>`）补 `updatedAt DESC` 索引：

- 新建表由 `createRecordTableSql` 直接建（`idx_<table>_updated`）；
- 存量库由 v12 迁移逐表补齐。识别方式 = **列集合**含 `key`/`url`/`updatedAt`（`pragma_table_info`），
  不用表名后缀猜测，避免误伤未来新表。

迁移只执行 `CREATE INDEX IF NOT EXISTS`，可重复调用；不重写列、不搬数据；升级前备份沿用既有机制。

### D2 分析口径（契约 + 测试双重钉位）

| 指标 | 口径 | 理由 |
| --- | --- | --- |
| `totalMedia` / `watched` | `media` 行数 / `status = 2` 的主体数 | 域 `Status.DONE` 是唯一「已完成」；`doing(3)` 不计入 |
| `averageRating` | `rating > 0` 的均分，两位小数 | 0 = 未评分，不能拉低均分 |
| `byKind[].watched` | 该类型内 `status = 2` 主体数 | 与全局同口径 |
| `byStatus` | 固定输出 0..3 四档（缺档补 0） | 前端无需补齐；快照断言稳定 |
| `byPlatform` | `media_provider_link` 行数 | 一个主体可关联多个平台；平台分布的分母是**关联数** |
| `totalRecords` | 全部派生表行数之和 | 镜像规模；不把 media 计入 |
| 检索 `url` / `posterUrl` | media: url=null、posterUrl=海报；record: url=外链、posterUrl=null | 第一版把 media 海报塞进 url，UI 会误当外链渲染 |

`byKind` / `byPlatform` 排序 = 条数倒序、同数按键升序（稳定输出）；跨实体检索合并后按 `updatedAt` 倒序、
同刻按 `source`/`key` 稳定排序，再截断 limit。`LIKE` 元字符（`%`/`_`）一律按字面转义。

### D3 不采纳「FTS5 全文索引」与「汇总表」

- **FTS5**：默认 `unicode61` 分词不切中文，中文检索仍需 `LIKE '%q%'`；改 `trigram` 会显著增大索引体积，
  而本产品是单用户本地库，收益不成立。**重评条件**：出现 >10 万行且用户报告检索延迟。
- **汇总表/物化视图**：当前聚合 SQL 在本地规模下是毫秒级；提前建汇总表需要一致性维护与失效策略（违反 YAGNI），
  **重评条件**：概览端点出现可测量的慢查询（>50ms）或跨进程并发写。

## 影响

- schema `user_version` 11 → 12；`migrations.spec` 的版本断言、web 记录 e2e 的 `schema v12` 文案同步更新。
- 写路径增加索引维护成本（本地单用户可忽略）；读路径的列表/检索排序可直接走索引。
- 分析口径由 `api-warehouse` 的 zod schema（响应形状）+ 端点测试固定；web 只消费、不二次聚合。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| v11 → v12 升级保数据 | `migrations.spec` v12 用例：逐级跑到 v11、手工建 v11 形状派生表、`migrate()` 后行数不变 |
| 索引真的被用上 | 同用例 `EXPLAIN QUERY PLAN`：`idx_media_kind_updated` / `idx_douban_movie_updated` 命中 |
| 分析口径 | `server-api-warehouse.spec`：overview 聚合、byStatus 四档、平台分母、search 字面 LIKE 与 url/posterUrl 语义 |
| 现有回归 | 全量 server 单测 174/174；全仓 `type-check` 通过 |
