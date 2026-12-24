# umpp 报告 — 媒体库备份导入（2026-12-12，round 7）

> 目标继续：备份导出（round 6）之后的恢复闭环，app/web 全链路 + 真实 UI 操作。umreview 见 `docs/audit/umreview-media-backup-import-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

ADR-125 只导出：删除/换机后没有回灌路径。需要定义：覆盖还是增量、标注如何映射、无平台标识条目如何提示重复、导入前如何校验不可信 JSON。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 格式校验 | `parseMediaBackup`：JSON + 轻量形状守卫（formatVersion 1、marks/media、links/markIds）；**不引 zod** | ADR-126 D2 |
| 映射 | 标注按 name 复用/新建；`markId` 映射；媒体 create 带 links/fields/status/rating/comment/seasons | ADR-126 D1 |
| 去重 | `(platform,providerId)` 占用 → server 409 → skipped；不覆盖 | ADR-031 / D1 |
| UI | 数据仓库页头「导入备份」→ 原生 file picker → 解析 → 确认框（条数/标注/无 link 警告）→ 导入 toast → 刷新概览/事件 | ADR-126 D3 |
| 预算 | 逻辑/词典留在仓库懒加载 chunk；抽 `WarehouseBackupImport.vue` 控 600 行 | ADR-038/126 |

## 3. 变更文件

- `packages/contracts/src/api-media.ts`：备份 zod schema（供格式契约/未来服务端导入；Web 不引）
- `apps/web/src/warehouse/{backup-import.ts,WarehouseBackupImport.vue,WarehouseView.vue,locales.ts,warehouse.css}`、`warehouse/api.ts`（导出）
- 测试：`web-warehouse-backup-import.spec`、`web-warehouse-import.spec`、`web-ui-consumption.spec`（file input 白名单）、`web-bundle-budget.spec`（总包基线 112→114）
- 文档：`docs/adr/ADR-126-media-backup-import.md`、AGENTS、CHANGELOG、QUALITY

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | 解析/映射纯逻辑 | 3 个单测：坏 JSON/版本拒绝；create 请求空值不下发；标注复用/新建、409 skip、无 link 计数、多标映射 |
| W2 | UI round-trip | e2e：导出→API 删空 2 主体→导入→概览 2、marks 2、重开详情 `aria-pressed=true` |
| W3 | 预算/尺寸修正 | zod 值导入与 MoviesApi 全量 API 曾使 JS gzip 138.6/113.2；改轻量守卫 + 最小 HTTP 面、抽组件后 113.0 ≤ 114；首屏 raw 回基线 |
| W4 | 可访问性 | axe 首轮 critical「file input 无 label」→ 补 `aria-label`；仓库扫描通过 |
| W5 | 全量 | 单元 **3821/3821**；server **184/184**；Web e2e **168/168**；构建/bundle/15 门禁绿 |

## 5. 风险与剩余

- **不覆盖**：同名标注复用，link 冲突跳过；要覆盖/合并需字段级冲突策略（另立项）。
- **无跨表事务**：客户端逐条 create；中途失败会留下部分导入，重跑对带 link 条目幂等（409 skip），无 link 条目会重复。
- **不恢复 id/recordVersion/sources/locked**：重建库，不是字节回滚。
- **大库**：逐条 HTTP 会慢；后续可评估服务端导入端点/批量事务。
- **预算**：总 JS gzip 基线从 112→114（仍低于 ADR-038 的 120）；首屏 raw 不变。

## 6. 提交状态

未提交；需要时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
