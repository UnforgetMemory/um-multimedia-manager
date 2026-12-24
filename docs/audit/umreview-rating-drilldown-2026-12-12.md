# umreview 报告 — 评分分布下钻（2026-12-12，round 20）

> 基准：HEAD 仍 2478119；审查评分桶按钮、跨视图 minRating preset、0 分边界。**全部变更未提交**。

## 1. 变更范围

- WarehouseInsights 评分桶按钮/事件；WarehouseView/App/MoviesView preset；三语；评分下钻 e2e；ADR-138

## 2. 审查发现

### 已处理

**[Medium][UX] 评分分布只读**
- Impact：高分桶无法直接进入电影墙。
- Evidence：年份已有下钻，评分行仍 div。
- Recommendation（已执行）：1–10 桶 button + `filter-rating` + minRating preset。

**[Medium][Semantics] 0 分桶混合未评分/缺失值**
- Impact：若设 minRating=0，等于无筛选，误导用户。
- Evidence：warehouse byRating 固定 0 桶包含未评分。
- Recommendation（已执行）：0 桶保持只读；1–10 才下钻。

**[Low][Test] 初版 e2e 点击 9 分桶但种子只有 6/10 分**
- Impact：测试等待不存在的 button accessible name 超时。
- Evidence：axe snapshot 显示 9 分 0、10 分 1；实现无错。
- Recommendation（已执行）：改点 10 分真实非空桶；断言 1 卡。

### 未修复（非阻断）

**[Optional][Feature] 题材分布仍只读**
- Impact：无法直接按题材浏览。
- Evidence：genres 需要多选/集合 preset。
- Recommendation：后续设计 `genresPreset` 与清除提示。

**[Optional][State] rating preset 不持久化**
- Impact：刷新后丢失。
- Evidence：App ref。
- Recommendation：需要 URL/hash 方案再立 ADR。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `WarehouseInsights.vue` | 已检查；无异常 | 1–10 button，0 桶 template |
| `WarehouseView.vue` | 已检查；无异常 | event 透传 |
| `App.vue` | 已检查；无异常 | minRating preset/clear |
| `MoviesView.vue` | 已检查；无异常 | onMinRating/consumed |
| locales | 已检查；无异常 | filterRating 三语/ASCII |
| warehouse e2e | 已检查；已修 fixture | 10 分桶 → 1 卡 |
| ADR-138/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；无新依赖/端口。
- 无敏感信息；只使用 overview 现有数据。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3835 passed**（1.1m） |
| server 子集 | **184 passed** |
| Web e2e | **172 passed**（含 rating drilldown/axe；总 JS gzip 118 KiB 基线内） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| rating 1–10 button | overview.byRating | minRating preset | 10 分 e2e |
| 0 桶只读 | 未评分语义 | 无伪筛选 | 边界安全 |
| consumed | App ref | 重复点击 | 可重复触发 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | 0 桶边界/评分按钮 | 实现 |
| R2 | e2e 误选空 9 桶 | 改点 10 桶 | warehouse 4/4 |
| R3 | 全量 | 无新增代码 | unit 3835、server 184、e2e 172、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
