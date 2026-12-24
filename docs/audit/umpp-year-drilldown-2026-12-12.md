# umpp 报告 — 年份分布下钻（2026-12-12，round 19）

> 目标继续：把数据仓库的年份分布从只读统计变成筛选入口。umreview 见 `docs/audit/umreview-year-drilldown-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

年份分布显示「2014 年 1 部」，但用户要回电影墙再手动选年份；两视图缺直达。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| Insights | 年份行改原生 button（aria-label）；发 `filter-year` | ADR-137 D1/D2 |
| WarehouseView | 透传 `filter-year` | D1 |
| App | 一次性 `movieYearPreset`；设置后切 movies | D1 |
| MoviesView | `yearPreset` prop + `year-preset-consumed`；应用 `onYear` 后清空 | D1 |
| 测试 | 点 2014 → 电影墙 1 张星际穿越卡 | 行为变更 |

## 3. 变更文件

- `apps/web/src/warehouse/{WarehouseInsights.vue,WarehouseView.vue,warehouse.css,locales.ts}`
- `apps/web/src/App.vue`、`apps/web/src/movies/MoviesView.vue`
- `apps/web/tests/e2e/web-warehouse.spec.ts`（+1）
- 文档 ADR-137、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| e2e | 年份分布 2014 点击 → 电影墙 1 卡「星际穿越」 |
| 语义 | 原生 button + aria-label；焦点环 `--ui-brand` |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **171/171**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 只支持年份；题材/评分分布仍只读。
- 一次性 preset：其他筛选保持默认；同一年重复点击通过 consumed 清空可再次触发。
- 跨视图状态不持久化；刷新后回到默认电影墙。
- 无 API/schema/首屏变化。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
