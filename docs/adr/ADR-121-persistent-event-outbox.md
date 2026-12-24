# ADR-121 持久化服务流 outbox 与活动分析（schema v13）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-118（服务流 + 进程内 outbox）、ADR-119（分析面）、`apps/server/src/flow/events.ts`
- 范围：`packages/database/src/migrations.ts`（v13）、`apps/server/src/flow/events.ts`、`apps/server/src/warehouse/analytics.ts`、`packages/contracts/src/api-warehouse.ts`、`apps/web/src/warehouse/`

## 背景

ADR-118 的 outbox 是**进程内环形缓冲**：`/api/warehouse/events` 只能看到本次进程生命周期内的事件，重启即失。它作为技术栈 demo 足够，但带来三个真实缺口：

1. 数据仓库页面刷新/重启后「服务流事件」清空，用户无法回看刚发生的写入；
2. 事件无法参与任何跨时间的聚合（只有当前进程的瞬时窗口）；
3. `media.status/rating` 的值域只由 HTTP 边界 zod 把关，直接 SQL / 未来旁路写入没有 SQLite 层防线。

本期把 outbox 落到 SQLite，并复用同一张表做「近 7 日活动」聚合；同时给 media 补值域触发器。仍不引入事件消费者/投递保证（本地单用户，outbox 是观测/审计面，不是数据权威）。

## 决策

### D1 `flow_event` 表（v13）

```sql
CREATE TABLE flow_event (
  seq     INTEGER PRIMARY KEY AUTOINCREMENT, -- 稳定同刻排序（at 相同按写入序）
  id      TEXT NOT NULL UNIQUE,              -- 事件对外 id（UUID）
  type    TEXT NOT NULL,
  at      TEXT NOT NULL,                     -- ISO-8601 UTC
  payload TEXT NOT NULL                      -- JSON 文本（读取容错）
);
CREATE INDEX idx_flow_event_at        ON flow_event (at DESC);
CREATE INDEX idx_flow_event_type_at   ON flow_event (type, at DESC);
```

- `seq` 而不只靠 `id`：同一毫秒内的事件必须按写入顺序返回（此前内存数组天然有序；DB 若按随机 UUID 决胜会抖动）。
- `at` 索引支撑新→旧列表；`(type, at)` 为未来按类型过滤留位（本期未开放参数）。
- 事件表**不参与** `/api/stores`（记录表判定要求 `key`+`url` 列，天然排除）。

### D2 EventLog 双形态

- `new EventLog(db)`：写入/读取 `flow_event`；`new EventLog()` 保留进程内环形缓冲（单测与无 DB 调用方）。
- 写入失败（DB 关闭/序列化失败）**不得中断业务流**：`emit` 捕获并走 `console.error` 运维通道后返回事件对象。
- 读取容错：`payload` 坏 JSON 降级为原文字符串，不让整个列表 500。
- 保留策略：`EVENT_RETENTION_DAYS = 30`。`createApp` 启动时 `prune(cutoff)`；长驻进程在写入路径最多每小时再 prune 一次（`nextPruneAt`），避免「重启才清理」。不新增 env（本地固定窗口，避免再增一个可配错的安全面）。
- 单次读取上限 500（HTTP `limit` 上限 200）；`size` 为全量 `COUNT(*)`，与列表 limit 解耦。

### D3 活动聚合（overview 扩展）

- `WarehouseOverview` 增加 `eventCount`（全量事件数）与 `activity`（固定 7 档，最早→最新，UTC 按日，缺日补 0）。
- SQL：`substr(at,1,10)` 分组，起点 `YYYY-MM-DDT00:00:00.000Z`；本地时区/夏令时不影响口径。
- Web 数据仓库新增「近 7 日活动」面板（条长以窗口最大值为分母）；事件列表仍显示明细。
- 7 天窗口是展示口径，不改变保留窗口（30 天）。

### D4 media 值域触发器（v13）

```sql
BEFORE INSERT ON media ... WHEN NEW.status NOT BETWEEN 0 AND 3 OR NEW.rating NOT BETWEEN 0 AND 10
BEFORE UPDATE OF status, rating ON media ... 同上
```

- 只约束 `status`/`rating`（0–3 / 0–10，域 `Status` / `Rating` 的既有语义）；`UPDATE OF` 限定列，历史异常行可通过更正该列修复，不被无关字段更新卡死。
- 触发失败文案 `media.status/rating out of range`，与既有 seasons 触发器同风格。

### D5 明确不做

| 项 | 理由 / 重评条件 |
| --- | --- |
| 事件投递保证 / 消费者位点 | 本地单用户；outbox 只服务 UI 与审计。出现外部消费者时再做 ack/重放 |
| 业务写与事件写同事务 | 仓储自有事务边界；同一事务需要重构所有 repository。当前接受「极端崩溃丢事件」，事件不承载数据权威 |
| 事件行数硬上限 | 30 天保留已足够；硬上限会在高频写入时丢最近事件 |
| 按类型/时间范围查询参数 | 表结构已加索引；有真实筛选需求时再开放 wire 字段 |

## 影响

- schema `user_version` 12 → 13；`migrations.spec` 版本断言、web 记录 e2e 的 `schema v13` 文案同步。
- `EventLog` 构造函数可选 DB；测试无 DB 路径不变；`createApp` 启动多一次 prune 查询（毫秒级）。
- 事件持久化使 `/api/warehouse/events` 从「本次进程」变成「最近 30 天」；payload 形状不变。
- media 直写 SQL 若带越界 status/rating 会失败（预期收紧）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| v12 → v13 升级 | `migrations.spec` v13 用例：旧 media 行保留；flow_event 列/索引；同 `at` 按 seq 新→旧；重复 id 拒写 |
| media 值域 | 同用例：0/0、3/10 边界通过；4/11 与越界 update 被触发器拒绝 |
| 事件持久化 | `server-api-warehouse.spec`：写事件 → 关 app → 同 DB 重开仍可读；2020 年事件启动时被 prune；滚动保留用例证明长驻进程下一次写入会清 30 天前旧行 |
| 活动聚合 | 同 spec：07-05/08/11 三日事件 → 7 档补零，`eventCount=4` |
| 分析端点回归 | `/api/warehouse/overview` 空库/种子事件计数与 7 档活动；server 单测 **180/180** |
| Web | `web-warehouse.spec`：7 档活动条 + 「共 3 个事件」；首屏预算 3/3（73.7 ≤ 74.0 KiB） |
