# ADR-127 年份筛选与媒体 facets（schema v16）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-119（分析索引）、ADR-124（year 值域/年份分布）、ADR-059（服务端筛选）
- 范围：`packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`、`packages/application/src/media-ops.ts`、`apps/server/src/routes/media.ts`、`apps/web/src/movies/`

## 背景

1. 电影墙的题材/评分已下沉到 SQL，但**年份**只能看不能筛；`GET /api/media` 没有 `year`。
2. 筛选面板的题材/年份选项若从「已加载页」推导，库超过单页时选项不完整（与 ADR-059 修过的过滤漏项同源）。
3. v15 只有 `idx_media_year`；年份筛选通常先按 kind 收窄，组合索引缺失。

## 决策

### D1 schema v16：`idx_media_kind_year`

```sql
CREATE INDEX idx_media_kind_year ON media (kind, year);
```

- 服务 `WHERE kind = ? AND year = ?` 与 facets 的 `GROUP BY year`（先 kind 后 year）。
- 保留 v15 单列 `idx_media_year`：全库年份分布/无 kind 条件仍用得上；两索引写入成本可接受（本地单用户）。

### D2 `GET /api/media/facets?kind=`

```jsonc
{
  "genres": [{ "genre": "科幻", "count": 3 }],
  "years": [{ "year": 2024, "count": 2 }]
}
```

- `kind` 可选（媒体类型枚举）；非法 400。
- genres 用 `json_each` 展开，**与 analytics 相同的 JSON 双层 CASE 容错**（坏行按空数组）；按 count 倒序、名称升序。
- years 仅 `year IS NOT NULL`，按 year 倒序（筛选下拉更自然），不截断。
- 只读、无事件；静态路径 `/facets` 先于 `/:id` 注册（与 `/backup` 同策略）。

### D3 `GET /api/media?year=YYYY`

- 契约 `year` coerce 1800–2200；与 kind/status/q/marks/genres/minRating 同层 AND。
- 精确年份（不是区间）；范围筛选需要 `yearFrom/yearTo`，等真实需求再加。
- 仓储 `MediaListQuery.year` 用参数化 `year = ?`；分页 total 与筛选同条件。

### D4 Web

- `MediaFilters.year`（字符串，'' 不限）；`buildQuery` 下发 `year`；`useMediaServerFilters` 签名包含 year（筛选变更立即重取，含 A→B→A 在途守卫）。
- `useMediaFacets` 按当前 kind 拉 facets，丢弃过期响应，失败保持空选项（不阻塞墙）。
- 筛选面板新增「年份」`UiSelect`（全部年份 + facets 年份）；清除筛选同时重置年份；角标计数 +1。
- 年份选项来自服务端 facets，而不是已加载页——修掉「第 2 页才出现 1990 年代」的选项缺失。

## 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 年份区间控件 | 双输入/校验/URL 状态更重；先精确年 |
| 题材 facets 接入 UI | 端点已返回 genres；现有题材 chips 仍从当前页统计（下一轮可切 facets，需保留已选不在 top 的项） |
| 服务端返回所有年份/题材用于墙 | 墙已 200/页；facets 独立请求更小且可缓存 |
| 迁移回填/重写 media | v16 只加索引，无数据变更 |

## 影响

- schema 15 → 16；`/health` 与 web records e2e 显示 v16。
- 新只读端点 + `year` query；web 客户端多一个 facets 请求（失败静默）。
- 筛选面板多一个年份下拉；三语 +2 键。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| v16 | `migrations.spec`：索引存在且列序 `kind,year`；真库 v4→v16 待复验 |
| facets/年份 | `server-api-media-facets.spec`：全库/kind 收窄计数、年份倒序、静态路由优先；year=2014 命中、1999 空、1799 400 |
| Web | `web-movies-year.spec`：facets 选项 2014/2023，选中精确命中，清除恢复 2 条 |
| 签名 | `web-media-server-filters.spec`：year 进入签名；A→B→A 仍重取 |
| 回归 | 单元 **3826/3826**；server **184/184**；Web e2e **169/169**；type-check/构建/bundle/15 门禁绿 |

预算：年份筛选/词典使首屏 raw 286.1 KB；基线 286→288 KB（仍远低于 ADR-038 的总量约束），总 JS gzip 114 KiB 不变。
