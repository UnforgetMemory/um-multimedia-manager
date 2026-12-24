# ADR-122 派生记录表值域触发器与检索分页（schema v14）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-119（分析索引/口径）、ADR-121（v13）、`apps/server/src/warehouse/analytics.ts`
- 范围：`packages/database/src/migrations.ts`（v14 + `createRecordTableTriggersSql`）、`packages/contracts/src/api-warehouse.ts`、`apps/server/src/{warehouse/analytics.ts,routes/warehouse.ts}`、`apps/web/src/warehouse/`

## 背景

1. **派生表缺值域防线**：v13 给 `media` 补了 status 0–3 / rating 0–10 触发器，但「平台×类型」一类型一表的派生记录表（15 张 + 未来新表）仍只有 zod 边界。直接 SQL/未来旁路写入可以落越界值。
2. **检索只能取前 30 条**：`/api/warehouse/search` 没有 offset/source，Web 也没有「加载更多」；命中多时用户只能看到截断结果，且无法区分 media / 镜像记录。
3. 派生表 UNION 内层 `ORDER BY updatedAt DESC` 没有决胜键，同刻行在 LIMIT 边界可能被随机丢弃。

## 决策

### D1 v14：派生记录表值域触发器

```sql
CREATE TRIGGER IF NOT EXISTS "<table>_value_domain_insert"
BEFORE INSERT ON "<table>"
FOR EACH ROW
WHEN NEW.status NOT BETWEEN 0 AND 3 OR NEW.rating NOT BETWEEN 0 AND 10
BEGIN SELECT RAISE(ABORT, 'record.status/rating out of range'); END;

CREATE TRIGGER IF NOT EXISTS "<table>_value_domain_update"
BEFORE UPDATE OF status, rating ON "<table>" ...
```

- 新建表：`createRecordTableSql` 直接带上触发器（`ensureRecordTable` 共用），无需额外迁移；
- 存量表：v14 逐表补齐；识别方式 = 列集合含 `key`/`url`/`updatedAt`（与 v12 同口径，不按表名后缀猜）；
- `UPDATE OF status, rating` 只约束这两列：历史异常行可通过更正该列修复，不被无关字段更新卡死；
- 失败文案 `record.status/rating out of range`，与 media 的 `media.status/rating out of range` 同风格。
- 边界：v14 **不扫描/改写**存量越界行（避免迁移期失败）；这类行在被更新 status/rating 时才会被拒，需先修数据（与 v13 media 同口径）。

### D2 检索分页与来源过滤

`GET /api/warehouse/search` 新增：

| 参数 | 约束 | 默认 | 含义 |
| --- | --- | --- | --- |
| `offset` | int 0–10000 | 0 | 合并结果集偏移（上限防极端 OFFSET 拖垮本地查询） |
| `source` | `all` / `media` / `record` | all | 只查 media / 只查镜像表 / 两者 |
| `limit` | 1–100 | 30 | 每页大小（Web 用 10） |

响应增加 `hasMore: boolean`（当前页之后是否还有命中），作为前端「加载更多」唯一判据；不再返回可能昂贵的跨表 `total`。

**正确性关键**：每个来源至少取 `offset + limit + 1` 条。任一来源中排在该窗口之外的行不可能进入合并结果当前页；`+1` 用于 `hasMore`。合并后按 `updatedAt DESC, source, key` 稳定排序，再 `slice(offset, offset+limit)`。

**tie-break 修正**：派生表 UNION 内层补 `ORDER BY updatedAt DESC, key ASC`，同刻行不再因 LIMIT 边界随机丢失。

### D3 Web「加载更多」

- 每页 10 条；`hits` + `hasMore` 状态；
- `loadMore` 以 `hits.length` 为 offset 追加；失败时**保留已渲染结果**，横幅提示，按钮可重试；
- 请求代号 `searchGeneration`：新检索/重置让在途响应失效，避免旧页覆盖新查询；
- 空态/重置同时复位 `hasMore` 与 `loadingMore`。

### D4 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 跨表 `total` | 每次要扫 media + 全部派生表；本地 UI 只需要「还有没有」。出现「跳页」需求再评估缓存计数 |
| Cursor/keyset 分页 | 当前排序键是 `updatedAt`，同刻并列多；offset 在 1 万行内足够，先不引入复合游标 |
| FTS5/trigram 搜索 | 中文分词与索引体积成本高；见 ADR-119 D3 重评条件 |
| 记录表 `kind` 白名单触发器 | kind 由 store 表名承载，表自身无 kind 列；不引入冗余列 |

## 影响

- schema `user_version` 13 → 14；`migrations.spec` 版本断言、web 记录 e2e `schema v14` 同步。
- 派生表写入越界 status/rating 会被 SQLite 拒绝（预期收紧）；正常 API 写入已由 zod 保证。
- `/api/warehouse/search` 响应形状新增 `hasMore`（web 客户端同步）；旧只读消费者若忽略新字段仍可用。
- Web 检索默认只渲染 10 条，DOM 量下降；「加载更多」多一次请求（本地毫秒级）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| v13 → v14 升级 | `migrations.spec`：v13 形状存量表补两触发器；合法 0/0、3/10 通过，4/11 插入与越界 update 拒绝；`ensureRecordTable` 新表建表即带触发器 |
| 旧库真实升级 | 本机 v4 副本 → v14：media 6 触发器等既有对象保留，派生表新增值域触发器（见 umreview 报告） |
| 分页/过滤 | `server-api-warehouse.spec`：5 条「page」记录 limit=2 offset 0/2/4 逐页 keys 与 hasMore；source=media 空、source=record 命中；非法 offset/source 400 |
| Web | `web-warehouse.spec`：12 条「分页」记录 → 首页 10 条 + 「加载更多」→ 12 条、按钮消失；stats 镜像行数 15 |
| 回归 | 单元 **3810/3810**；server **181/181**；Web e2e **165/165**；构建/15 门禁见 umpp 报告 |
