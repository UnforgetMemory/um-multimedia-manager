# ADR-138 评分分布下钻

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-118/119（仓库分析）、ADR-137（年份下钻）、ADR-059（minRating 筛选）
- 范围：`apps/web/src/{App.vue,warehouse/WarehouseInsights.vue,WarehouseView.vue,movies/MoviesView.vue}`

## 背景

年份分布已可下钻，评分分布仍是只读条形。用户看到高分桶后应能直接进入电影墙查看这些主体。

## 决策

- 评分 `1–10` 桶改为原生 button（0 分桶保持只读，避免「最低评分 0」伪筛选）；
- 点击发 `filter-rating(minRating)`，经 `WarehouseView → App → MoviesView` 一次性 preset；
- MoviesView 应用 `minRating` 后 emit consumed，父级清空，重复点击可触发；
- 既有 `/api/media?minRating=` 与筛选签名复用，不新增端点/schema；
- button 可见文本构成 accessible name，`title` 说明「评分不低于 X」，避免 axe label-content-name-mismatch。

## 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 0 分桶下钻 | 0 表示未评分/缺失混合，不能表达有效业务筛选 |
| 题材分布下钻 | 需要 genres preset 与多选语义；下一步单独设计 |
| 多个评分桶同时选 | 当前筛选是 minRating；多桶集合需新契约 |

## 影响

- 仓库评分条从只读变为 1–10 可下钻；年份行为不变；主包/服务端契约不变。
- Web 跨视图 preset 增加 `minRatingPreset`；无 preset 时行为不变。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| Web | 评分 10 桶点击 → 电影墙 1 张高分主体卡 |
| A11y | 复用原生 button/可见文本名；axe 扫描无 serious/critical |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **172/172**；15 门禁/构建/bundle 绿 |
