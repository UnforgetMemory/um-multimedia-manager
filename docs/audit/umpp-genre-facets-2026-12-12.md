# umpp 报告 — 题材 facets 驱动筛选（2026-12-12，round 9）

> 目标继续：筛选选项一致性（ADR-059/127 的收尾）。umreview 见 `docs/audit/umreview-genre-facets-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

ADR-127 已让年份选项来自 `/api/media/facets`，但题材 chips 仍由 `useMediaClientFilters` 从**已加载 entries**统计：

- 库 >200 条时，未加载页才出现的题材选项缺失；
- 计数是当前页局部值；
- 选中题材不在 Top14 时靠旧「保留已选」逻辑兜底，但仍是第二事实源。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 选项 | `MediaFilterDialog` 用 `facets.genres` 生成 Top14 + 已选保留；计数全库 | ADR-128 D1 |
| 清理 | `useMediaClientFilters` 不再接收 entries、不再算 genreOptions；MoviesView 不再传递 | D2 |
| 预算 | facets 仍在懒加载 Modal 内；不拉回主包 | ADR-038 |
| 测试 | 现有题材/年份/商品筛选 e2e；单测去掉 entries 统计断言；facets composable 覆盖 | 行为变更 |

## 3. 变更文件

- `apps/web/src/movies/MediaFilterDialog.vue`、`use-media-client-filters.ts`、`MoviesView.vue`
- `apps/extension/tests/unit/web/web-media-filters.spec.ts`（移除 entries/题材统计断言）
- `docs/adr/ADR-128-genre-facets-ui.md`、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 题材筛选 | `web-media-kinds.spec`：科幻/剧情/评分/清除/商品分类全绿 |
| 年份/facets | `web-movies-year.spec`：2014/2023/清除 |
| 单测 | 3826/3826；facets composable 过期/失败/kind |
| 预算/尺寸 | bundle 3/3；size PASS（mock 600 行） |
| 全量 | server 184/184；Web e2e 169/169；15 门禁绿 |

## 5. 风险与剩余

- dev mock 无 facets（ADR-127 已知）；真实 server/e2e 正常。
- Top14 截断 + 已选保留；未提供「全部题材」展开。
- 没有新增 schema/API。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
