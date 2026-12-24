# umpp 报告 — 年代筛选与排序 UI（2026-12-12，round 15）

> 目标继续：按年代浏览媒体库，并补齐年份排序的 UI 验证。umreview 见 `docs/audit/umreview-decade-filter-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

已有精确年份筛选与 `sort=year`，但用户常按「80/90/00/10 年代」浏览；UI 也没有年份排序的 e2e。另发现 FE `buildQuery` 有 `decade` 但 `api.fetchMedia` 未拼查询参数。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | `decade`（1800–2200，必须 10 的倍数） | ADR-133 D1 |
| SQL | `year >= decade AND year < decade+10`；复用年份索引 | D1 |
| Web | `MediaFilters.decade`、签名、buildQuery、**API 查询串**；年代选项由 facets/fallback 年份聚合 | D2 |
| UI | 筛选面板「年代」下拉（2010–2019 等）；年份排序 UI e2e | D2 |
| 测试 | server decade 命中/400；e2e 2010s/2020s + sort year；全量 | 行为变更 |

## 3. 变更文件

- `packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`
- `apps/web/src/movies/{api.ts,use-media-filters.ts,use-media-server-filters.ts,use-media-library.ts,MediaFilterDialog.vue,MediaFilterPanel.vue,MoviesView.vue}`、三语
- 测试：`server-api-media-facets.spec.ts`、`web-media-server-filters.spec.ts`、`web-movies-year.spec.ts`
- 文档：ADR-133、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 服务端 | `decade=2010` → 2014/2019（sort=year），`decade=2015` → 400 |
| Web | 年代 2010–2019 → 星际穿越；2020–2029 → 奥本海默；排序「年份」→ 2023 在前 |
| 全量 | 单元 **3834/3834**；server **184/184**；Web e2e **170/170**；构建/bundle/15 门禁绿 |

## 5. 风险与剩余

- 年代选项来自 facets/entries 年份聚合；无年份条目不出现。
- decade 与 year 可同时设置（交集），UI 未互斥；清除筛选同时重置。
- 无年份区间 `yearFrom/yearTo`；当前年代 + 精确年覆盖主路径。
- 无 schema 变更。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
