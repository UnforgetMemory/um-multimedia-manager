# umpp 报告 — 记录表值域触发器与检索分页（2026-12-12，round 3）

> 目标继续：「更强表结构/SQLite 适配 + 功能特性 + 全链路」。本轮落 schema v14（派生表值域）与检索分页/来源过滤；umreview 见 `docs/audit/umreview-record-domain-pagination-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

- v13 只给 `media` 补了 status/rating 触发器；15 张动态「平台×类型」派生表及未来新表仍可被直接 SQL 写入越界值。
- `/api/warehouse/search` 固定只回前 N 条、无来源过滤；Web 只能看到截断结果；派生表 UNION 排序缺决胜键，同刻行在 LIMIT 边界可能随机丢。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| schema | v14：所有派生记录表 `status 0–3 / rating 0–10` 触发器；新表建表即带 | ADR-122 D1 |
| 契约 | search query 新增 `offset`(0–10000)/`source`(all/media/record)；响应 `hasMore` | ADR-122 D2 |
| 分析 | 每来源取 `offset+limit+1`；合并排序后切片；派生表 UNION 内层补 `key` 决胜 | ADR-122 D2 |
| Web | 每页 10 条 + 加载更多；`hasMore`/请求代号/失败保留结果；三语 | ADR-122 D3 |
| 测试 | v13→v14、触发器值域、新表触发器、分页/过滤/hasMore、Web 分页 e2e | 行为变更 |
| 文档 | ADR-122、AGENTS/CHANGELOG/QUALITY | 同步 |

## 3. 变更文件

- 核心：`packages/database/src/migrations.ts`（v14 + `createRecordTableTriggersSql`）、`packages/contracts/src/api-warehouse.ts`、`apps/server/src/warehouse/analytics.ts`、`apps/server/src/routes/warehouse.ts`
- Web：`apps/web/src/warehouse/{api.ts,WarehouseView.vue,locales.ts,warehouse.css}`
- 测试：`migrations.spec`、`server-api-warehouse.spec`、`web-warehouse-api.spec`、`web-warehouse-locales.spec`、`web-warehouse.spec`、`web-records.spec`
- 文档：`docs/adr/ADR-122-record-domain-and-search-pagination.md`、AGENTS、CHANGELOG、QUALITY

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | v14 迁移与触发器 | `migrations.spec` 14/14：存量表补两触发器；0/0、3/10 通过；4/11 插入/更新拒绝；`ensureRecordTable` 新表即带 |
| W2 | 分页/过滤 API | `server-api-warehouse`：5 条 page 记录 limit=2 offset 0/2/4 → keys 与 hasMore；source=media 空、source=record 命中；非法 offset/source 400 |
| W3 | Web 加载更多 | `web-warehouse`：12 条分页记录 → 10 条 + 加载更多 → 12 条、按钮消失；stats 镜像行 15 |
| W4 | 全量回归 | 单元 **3810/3810**；server **181/181**；Web e2e **165/165**；扩展 smoke **11/11**；构建 + 15 门禁绿 |
| W5 | 真库升级 | 本机 v4 副本 → v14：15 张派生表触发器齐全（missing=[]），media 12 行保留 |

## 5. 风险与剩余

- v14 不扫描存量越界行；此类行更新 status/rating 时会被拒，需先修数据（与 v13 media 同口径，ADR-122 D1 已注明）。
- 分页是 offset 模式：上限 10000；极深翻页仍会取 `offset+limit+1` 行。数据量增长后评估 keyset/游标。
- 无跨表 `total`（只回 hasMore）；若未来需要「跳页」再加缓存计数。
- FTS5/trigram 仍未引入（ADR-119 D3 重评条件）。

## 6. 提交状态

未提交；需要时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
