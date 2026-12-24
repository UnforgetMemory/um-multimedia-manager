# umpp 报告 — 评分分布下钻（2026-12-12，round 20）

> 目标继续：评分分布从只读条形变为可筛选入口。umreview 见 `docs/audit/umreview-rating-drilldown-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

年份已可下钻，但评分分布仍只读；用户看到「10 分 1 部」后需回电影墙再手选最低评分。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| Insights | 1–10 分桶原生 button；发 `filter-rating` | ADR-138 |
| WarehouseView | 透传 `filter-rating` | D1 |
| App | `minRatingPreset` 一次性状态；切 movies | D1 |
| MoviesView | prop/emit/watch → `onMinRating` → consumed 清空 | D1 |
| 0 分桶 | 保持只读（不发送 minRating=0 伪筛选） | 决策 |
| 测试 | 评分 10 桶 → 电影墙 1 卡 | 行为变更 |

## 3. 变更文件

- `apps/web/src/warehouse/{WarehouseInsights.vue,WarehouseView.vue,locales.ts}`
- `apps/web/src/App.vue`、`apps/web/src/movies/MoviesView.vue`
- `apps/web/tests/e2e/web-warehouse.spec.ts`（+1）
- 文档 ADR-138、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| e2e | 评分 10 桶点击 → 电影墙 1 卡 |
| 年份 | 既有 2014 下钻仍绿 |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **172/172**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 0 分桶不可下钻（未评分语义不明确）。
- 题材分布仍只读；需要 genres 多选 preset。
- preset 不持久化；刷新回默认。
- 无 API/schema/首屏变化。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
