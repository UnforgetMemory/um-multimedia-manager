# umpp 报告 — 深度分析面板与 media 值域 v15（2026-12-12，round 5）

> 目标继续：更强表结构/SQLite 适配 + 各类功能特性 + app/web/backend 全链路。umreview 见 `docs/audit/umreview-media-insights-v15-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

- media 的 `year` / `runtime` 仅有 HTTP zod 校验，SQLite 直写无防线（v13/v14 已覆盖 status/rating，但元数据没有）。
- 数据仓库只有类型/状态/平台/活动切片，缺评分、年份、题材与高分榜；对「个人媒体库」而言洞察偏运维。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| schema | v15：year 1800–2200 / runtime 0–10000 触发器 + `idx_media_year` | ADR-124 D1 |
| 聚合 | overview 新增 `byRating`（11 档）、`byYear`（Top10）、`topGenres`（Top10，JSON 容错）、`topRated`（5） | ADR-124 D2 |
| 契约 | 对应 zod 子 schema；overview 必填字段 | zod 单一权威 |
| Web | 评分/年份/题材面板 + 高分榜（点击开详情）；组件提取 `WarehouseInsights.vue` 守 600 行门禁 | ADR-124 D3 |
| 测试 | v15 迁移/边界、聚合口径、呈现层归一、e2e 面板与高分榜深链接 | 行为变更 |

## 3. 变更文件

- schema：`packages/database/src/migrations.ts`、`migrations.spec`、`web-records.spec`
- contracts/analytics：`packages/contracts/src/api-warehouse.ts`、`apps/server/src/warehouse/analytics.ts`、`server-api-warehouse.spec`
- Web：`warehouse/{presentation.ts,WarehouseView.vue,WarehouseInsights.vue,locales.ts,warehouse.css}`、`web-warehouse-presentation.spec`、`web-warehouse.spec`、`web-ui-consumption.spec`（复合按钮白名单）
- 文档：`docs/adr/ADR-124-…`、AGENTS、CHANGELOG、local-stack-guide、QUALITY

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | v15 迁移/触发器/索引 | `migrations.spec`：旧 media 行保留；1800/2200、0/10000 通过；1799/2201、-1/10001 拒绝；索引存在 |
| W2 | 聚合 API | `server-api-warehouse`：空库 11 档全 0；种子 rating 0/8、year 2019/2014、题材 3 项、topRated 8 分条目 |
| W3 | Web 面板/高分榜 | `web-warehouse`：评分 11 行、年份 2 行、题材空态、高分榜 2 条；点击打开详情 |
| W4 | 全量回归 | 单元 **3815/3815**；server **182/182**；Web e2e **166/166**；type-check/构建/bundle/15 门禁绿 |
| W5 | 真库升级 | 本机 v4 副本 → v15：`idx_media_year` + 2 个 meta 触发器、12 行 media 保留 |

## 5. 风险与剩余

- 存量 media 若存在越界 year/runtime，v15 不扫描，更新这两列时会被拒（与 v13/v14 同口径）。
- `topGenres` 对非法 JSON 行按 `[]` 忽略（不 500，但坏行不会出现在分析里）；写入侧已有 v6 JSON 触发器。
- `byYear`/`topGenres` 都是 Top10，长尾不展示；无图表库（保持首屏预算）。
- overview 增加 4 条聚合查询（固定数量，非 N+1）；本地毫秒级，未见慢查询。

## 6. 提交状态

未提交；需要时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
