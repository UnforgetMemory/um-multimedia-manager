# ADR-124 media 元数据值域（v15）与深度分析面板

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-119（分析口径）、ADR-121/122（v13/v14 触发器）、`apps/server/src/warehouse/analytics.ts`
- 范围：`packages/database/src/migrations.ts`（v15）、`packages/contracts/src/api-warehouse.ts`、`apps/server/src/warehouse/analytics.ts`、`apps/web/src/warehouse/`

## 背景

1. `media.year` / `media.runtime` 只有契约层（zod 1800–2200 / 0–10000）校验；SQLite 直写仍可落越界值，与 v13/v14 的 status/rating 防线不一致。
2. 数据仓库只有类型/状态/平台/活动切片；用户看不到评分分布、年份分布、题材 Top、高分榜，分析面仍偏「运维」。

## 决策

### D1 v15：media 元数据值域 + year 索引

```sql
CREATE INDEX idx_media_year ON media (year);

BEFORE INSERT ON media / BEFORE UPDATE OF year, runtime
WHEN (NEW.year IS NOT NULL AND (NEW.year < 1800 OR NEW.year > 2200))
  OR (NEW.runtime IS NOT NULL AND (NEW.runtime < 0 OR NEW.runtime > 10000))
→ RAISE(ABORT, 'media.year/runtime out of range')
```

- NULL 合法（未知年份/时长）；`UPDATE OF` 只约束两列，历史异常行可更正该列修复。
- `idx_media_year` 服务年份分布与未来按年筛选；不引入汇总表。

### D2 深度分析字段（overview 扩展）

| 字段 | 口径 |
| --- | --- |
| `byRating` | 固定 11 档（0–10），缺档补 0；分母 = 全部主体数（Web 百分比） |
| `byYear` | `year IS NOT NULL`，按条数倒序、同年数年份倒序，Top 10 |
| `topGenres` | `json_each(genres)`，按条数倒序、题材名升序，Top 10；**JSON 先验 `json_valid` + `json_type='array'`，坏行按 `[]` 忽略**，避免一条脏行 500 |
| `topRated` | `rating > 0`，`rating DESC, updatedAt DESC, id ASC`，Top 5；标题回退 `originalTitle → id` |

- 全部 SQL 参数化/纯常量；不引入用户输入拼接。
- 概览响应仍然是**单请求**：Web 不需要为四个面板再发 4 次请求；本地单用户规模下 4 条聚合查询是毫秒级。

### D3 Web 面板

- 新增「评分分布」（11 行）、「年份分布」（Top 10）、「题材 Top 10」、「高分榜」（5 条）。
- 评分条百分比以主体数归一；年份/题材条以窗口最大值为长度（计数文本仍为真实条数）。
- 高分榜整行是 `<button>`，点击经既有 `open-media` 事件切电影墙 + `#media=<id>` 深链接；海报走 `safeRecordUrl`。
- 空态/三语/装饰条 `aria-hidden` 沿用既有纪律。

### D4 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 引入图表库 | 原生 CSS 条 + 文本已足以表达；图表库会破坏首屏预算（ADR-111） |
| 汇总表/物化视图 | 当前聚合毫秒级；见 ADR-119 D3 重评条件 |
| 题材/年份筛选参数 | 先做只读分析；有真实筛选需求再接 `ListMediaQuery` |
| 按标注/平台交叉分析 | 展示价值待验证；marks 已有 usageCount |

## 影响

- schema 14 → 15；`/health` 与 web 记录 e2e 显示 v15。
- media 直写越界 year/runtime 会被拒绝（预期收紧）。
- overview 响应增大（11 个评分桶 + 年份/题材/高分榜），仍在首屏数据仓库 chunk 内；首屏主包不变。
- 旧只读消费者忽略新字段仍可用；web 客户端同步新面板。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| v14 → v15 升级 | `migrations.spec`：旧 media 行保留；year 索引与两触发器；1800/2200、0/10000 边界通过；1799/2201、-1/10001 与越界 update 拒绝 |
| 聚合口径 | `server-api-warehouse.spec`：空库 11 档全 0；种子 rating 0/8 两桶、byYear 2019/2014、topGenres 三类、topRated 仅 8 分条目 |
| Web | `web-warehouse.spec`：评分 11 行、年份 2 行、题材空态、高分榜 2 条；点击高分榜打开详情并清理 hash |
| 表现层 | `web-warehouse-presentation.spec`：评分分母、年份/题材 max 归一、空数组不 NaN |
| 回归 | 单元 **3815/3815**；server **182/182**；Web e2e **166/166**；type-check/构建/15 门禁绿 |
