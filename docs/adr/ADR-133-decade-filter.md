# ADR-133 年代筛选（decade）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-127（year 筛选/facets）、ADR-132（年份排序/降级）
- 范围：`packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`、`apps/web/src/movies/`

## 背景

已有精确年份筛选与年份排序，但浏览「80/90/00/10 年代」需要反复换年份；年代聚合是常见入口。服务端 facets 已提供全部年份，Web 可无损聚合年代。

## 决策

### D1 契约与 SQL

`GET /api/media?decade=YYYY`：

- `decade` 必须是 10 的倍数（1800–2200），否则 400；语义 `[decade, decade+10)`。
- 仓储参数化 `year >= ? AND year < ?`；与 `year=` 精确筛选、genres/minRating/marks/kind 同层 AND。
- 复用 v15/v16 年份索引；不新增 schema。

### D2 Web

- 年代选项从当前 facets 年份（或 entries 兜底）聚合：`floor(year/10)*10`，去重倒序，label `2010–2019`；「全部年代」空值。
- 筛选模型新增 `decade`，进入服务端筛选签名与 `buildQuery`；清除筛选同时重置；角标 +1。
- 与精确年份并存：用户可先年代再细分年；两者同时设置时取交集。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 年份区间 yearFrom/yearTo | 双输入/校验成本更高；年代 + 精确年覆盖主路径 |
| 服务端返回 decades facets | Web 可无损从 years 聚合；省一次契约/查询 |
| 改写 v16 索引 | 现有 year/kind+year 已足够；不重复建索引 |

## 影响

- `decade` query 与 Web 下拉；无 schema 变更。
- 发现并修复 **FE 查询串漏发 decade**：`buildQuery` 有 decade 但 `api.fetchMedia` 未拼参数，e2e 抓到（URL 无 `decade` → 仍 2 条）。补上后年代筛选中。
- 无首屏增长（筛选 Modal 懒加载）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 服务端 | `server-api-media-facets.spec`：decade=2010 命中 2014/2019（2 条，sort=year 顺序），decade=2015 → 400 |
| Web | `web-movies-year.spec`：2010–2019 命中星际穿越、2020–2029 命中奥本海默；年份排序 2023 在前 |
| 回归 | 单元 **3834/3834**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |
