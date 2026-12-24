# umpp 报告 — 持久化事件 outbox 与活动分析（2026-12-12，round 2）

> 目标：继续「app/web 与 backend 全链路真实业务 + 更强表结构/SQLite 适配」；本轮聚焦 ADR-118 留下的非持久 outbox 与 schema v13。umreview 见 `docs/audit/umreview-event-outbox-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

ADR-118 的 `EventLog` 是进程内环形缓冲：`/api/warehouse/events` 重启即空；无法做跨时间聚合；`media.status/rating` 只有 HTTP zod 一层校验，SQLite 直写无防线。ADR-121 前的方案在本地也留下「事件只是 demo」的观感，与「数据仓库中台」目标不符。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| schema | v13：`flow_event(seq,id,type,at,payload)` + `at`/`(type,at)` 索引；media value-domain 触发器 | ADR-121 D1/D4 |
| 事件 | `EventLog` 可选 DB：持久化写入/读取、坏 payload 容错、写入失败不阻断业务；30 天保留（启动 + 写入路径每小时） | ADR-121 D2 |
| 分析 | `overview` 增加 `eventCount` + 7 档 UTC 活动（补零）；SQL 按日聚合 | ADR-121 D3 |
| 契约 | `warehouseActivityDaySchema` + overview 字段 | zod 单一权威 |
| Web | 数据仓库「近 7 日活动」面板（条长按窗口最大值），三语视图词典 | ADR-120/121 |
| 测试 | v13 迁移/触发器、事件重启持久化、滚动保留、活动补零、面板 e2e | 行为变更 |
| 文档 | ADR-121、ADR-118 回写、AGENTS/CHANGELOG/guide/QUALITY | 同步 |

## 3. 变更文件

- 核心：`packages/database/src/migrations.ts`、`apps/server/src/flow/events.ts`、`apps/server/src/app.ts`、`apps/server/src/warehouse/analytics.ts`、`packages/contracts/src/api-warehouse.ts`
- Web：`apps/web/src/warehouse/{presentation.ts,WarehouseView.vue,locales.ts}`
- 测试：`migrations.spec`、`server-api-warehouse.spec`、`server-flow.spec`、`web-warehouse-presentation.spec`、`web-warehouse-locales.spec`、`web-warehouse.spec`、`web-records.spec`
- 文档：`docs/adr/ADR-121-persistent-event-outbox.md`、ADR-118、`AGENTS.md`、`CHANGELOG.md`、`docs/local-stack-guide.md`、`packages/web-ui/QUALITY.md`

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | v13 迁移 + 触发器 | `migrations.spec` v13：列/索引/同刻 seq 排序/唯一 id；0–3 与 0–10 值域边界、越界 insert/update 拒绝 |
| W2 | EventLog 持久化/保留 | `server-api-warehouse`：重启后事件仍在；2020 事件启动 prune；长驻进程下一次写入清 30 天前旧行；坏 payload 降级解析（实现） |
| W3 | 活动聚合 + Web | 7 档补零单测；e2e 断言 7 条 + 「共 3 个事件」；首屏 73.7 KiB 预算 3/3 |
| W4 | 全量回归 | 单元 **3808/3808**；Web e2e **165/165**；扩展 smoke **11/11**；构建 + bundle（1201 KiB）通过；15 道静态门禁全绿 |
| W5 | 真库升级 | 本机 v4 副本 → v13：`flow_event` 五列 + 两索引、media 6 个触发器、12 行 media 不变 |

## 5. 风险与剩余

- 事件写入不与业务仓储同事务（ADR-121 D5 已裁）：极端崩溃可能丢一条事件；事件不承载数据权威。
- `flow_event.payload` 未设体积上限；当前 6 条内置流 payload 都是小对象。未来新增流若携带大对象，建议加 64KB 截断/拒写（未做）。
- `flow_event` 不设行数硬上限，以 30 天保留为准；高频写入场景需另评估。
- 事件查询只有 current limit，没有按类型/时间过滤（索引已留 `(type, at)`）。有真实筛选需求再开 wire 字段。

## 6. 提交状态

未提交；`git status` 仅本轮/上轮范围内变更。需要提交时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
