# ADR-126 媒体库备份导入（增量、按平台标识去重）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-125（备份导出）、ADR-031（link 占用 409）、ADR-032（marks）
- 范围：`apps/web/src/warehouse/backup-import.ts`、`WarehouseView.vue`、`warehouse/locales.ts`、`web-bundle-budget.spec.ts`
- 前置：备份格式 `formatVersion:1` 已由 ADR-125 定义

## 背景

ADR-125 只导出，不导入；删除/换机后无法从 JSON 回灌。导入必须明确三件事：**是否覆盖现有条目**、**标注如何映射**、**无平台标识的条目如何避免重复**。

## 决策

### D1 语义：增量导入，绝不覆盖

- 标注：按 **name** 复用既有定义；缺失则用备份的 name/color 新建；旧 `markId → 新 markId` 映射。
- 媒体：**只走 `POST /api/media` 新建**（带 links）。server 对已占用的 `(platform,providerId)` 返回 409 → 该条计 **skipped**，不更新现有主体。
- 无 links 的条目：没有去重键，按普通手工条目新建；重复导入会产生副本，确认框明确提示数量。
- 新主体的 fields/status/rating/comment/seasons 按备份创建；随后用映射后的 markIds 打标（`PUT /media/{id}/marks`）。
- 不恢复 `id`/`recordVersion`/`sources`/`locked`：本导入是「重建库」，不是字节级回滚；来源戳回落为手工创建（避免伪造采集来源）。

### D2 文件校验

- `parseMediaBackup` 先 `JSON.parse`，再走**轻量形状守卫**：`formatVersion===1`、marks/media 数组、必需标量/数组、links platform/providerId、markIds 字符串数组。
- **不引 zod**：值导入会把 `api-media`+zod 拉进仓库/首屏共享 chunk，触发 ADR-038 预算；形状守卫只保证导入可进行，字段内容由 server create 契约兜底（失败计 failed）。
- 未知 formatVersion / 坏 JSON / 坏形状 → 单条错误 toast，不进入确认框。

### D3 UI 与安全

- 数据仓库页头「导入备份」→ 原生 `<input type=file>`（必须原生文件选择器，已登记 consumption 白名单）→ 解析成功弹 `UiConfirmDialog`：条目数、标注数、无平台标识数、警告「不覆盖/不删除」。
- 确认后执行；按钮 loading + `busy-label`；完成 toast「新增/跳过/失败」；随后刷新概览与事件。
- 导入中/成功后不阻塞检索；失败逐条累计（最多展示 5 条摘要），整批不因单条失败中断。

### D4 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 覆盖/合并更新已有主体 | 需要字段级冲突策略（manual 来源、锁定、版本）；本轮先安全增量 |
| 服务端单事务导入端点 | 客户端逐条复用现有 create/link 契约；跨表事务另立项（ADR-125 D2 一致性） |
| 恢复 id/recordVersion | 与现有主体 id 冲突风险；备份用于重建而非回滚 |
| 用 ingest 端点导入 | ingest 一条一 link，无法保留多 link 主体；create 支持 links 数组 |
| 自动定时导入 | 需要文件监听/权限/冲突报告；显式按钮优先 |

## 影响

- 新增 `backup-import.ts`（纯逻辑 + 最小 HTTP 面，不引 MoviesApi 全量代码）与 view 状态；无 server/schema 变更。
- 备份 round-trip：导出 → 删除 → 导入（同一真 server）可恢复 media/links/marks。
- 总 JS gzip 基线 112 → **114 KiB**（备份导入 UI 约 +1 KB；仍低于 ADR-038 的 120 上限，首屏 raw 不变）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 解析/映射 | `web-warehouse-backup-import.spec`：非 JSON/坏版本拒绝；null/空值不下发；标注按名复用/新建；409 skipped；无 link 计数；多标映射 |
| round-trip e2e | `web-warehouse-import.spec`：导出 → API 删空 2 主体 → 导入 2 条 → 概览 2、marks 2、重开详情 `aria-pressed=true` |
| 不覆盖 | 同库重复导入时 link 409 计 skipped；e2e 验证 marks usage 各 1、无重复定义 |
| 预算 | 首屏 raw 不变；总 JS gzip 113.0 ≤ 114（ADR-038 120 内） |
| 回归 | 单元 **3821/3821**；server **184/184**；Web e2e **168/168**；type-check/构建/bundle/15 门禁绿 |
