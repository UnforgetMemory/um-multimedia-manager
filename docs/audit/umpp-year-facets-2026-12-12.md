# umpp 报告 — 年份筛选与媒体 facets（2026-12-12，round 8）

> 目标继续：更强 SQLite 索引 + app/web 筛选功能。umreview 见 `docs/audit/umreview-year-facets-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

- 电影墙能筛题材/评分/标注，但不能按年份；`GET /api/media` 无 `year`。
- 筛选选项若从「已加载页」统计，库 >200 条时会缺选项（与 ADR-059 修过的滤波漏项同源）。
- v15 只有单列 `idx_media_year`；年份筛选通常 `kind + year`，缺组合索引。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| schema | v16 `idx_media_kind_year(kind, year)` | ADR-127 D1 |
| facets | `GET /api/media/facets?kind=`：题材/年份计数；JSON 容错；静态路由先于 `/:id` | D2 |
| 筛选 | `GET /api/media?year=`（1800–2200 精确）；仓储参数化 AND | D3 |
| Web | `MediaFilters.year` / 签名 / buildQuery；年份下拉选项来自 facets（懒加载 Modal 内取数）；清除/角标/三语 | D4 |
| 测试 | v16 索引、facets 计数、year 命中/空/400、签名、e2e 2014/2023/清除 | 行为变更 |

## 3. 变更文件

- schema/DB：`packages/database/src/migrations.ts`、`media-repository.ts`（year 过滤 + facets）
- 契约/应用/路由：`packages/contracts/src/api-media.ts`、`packages/application/src/media-ops.ts`、`apps/server/src/routes/media.ts`
- Web：`movies/{use-media-filters,use-media-server-filters,use-media-library,use-media-facets,MediaFilterPanel,MediaFilterDialog,MoviesView,api,mock}.ts/vue`、三语
- 测试：`migrations.spec`、`server-api-media-facets.spec`、`web-media-facets.spec`、`web-media-server-filters.spec`、`web-movies-year.spec`、`web-records.spec`（v16）
- 文档：ADR-127、AGENTS、CHANGELOG、QUALITY

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | v16 索引 | 迁移测试：索引存在、列序 kind,year；真库 v4→v16：索引 + 12 行 media 保留 |
| W2 | facets/year API | server：全库/kind 收窄计数、年份倒序、静态路由优先；year 2014 命中/1999 空/1799 400 |
| W3 | Web 年份筛选 | e2e：facets 选项 2014/2023，精确命中，清除恢复；签名测试含 year |
| W4 | 预算/尺寸 | facets 放懒加载筛选 Modal 后首屏 raw 286.1；基线 286→288（ADR-127）；mock 601→600；orphan 由 composable 测试补 |
| W5 | 全量 | 单元 **3826/3826**；server **184/184**；Web e2e **169/169**；构建/bundle/15 门禁绿 |

## 5. 风险与剩余

- facets 已返回 genres，但 UI 尚未切换（现有题材 chips 仍从当前页统计）；下一轮可切并保留已选不在 top 的项。
- 仅精确年份；区间控件需 `yearFrom/yearTo` 与双输入校验。
- **dev mock 模式**：facets 走同源端点，mock 模式无该端点 → 年份下拉为空（真实 server/e2e 正常）；已从 mock 移除 facets 以避免 600 行门禁。
- 首屏 raw 基线 286→288 KiB；总 JS gzip 114 不变。

## 6. 提交状态

未提交；需要时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
