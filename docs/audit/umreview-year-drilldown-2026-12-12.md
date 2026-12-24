# umreview 报告 — 年份分布下钻（2026-12-12，round 19）

> 基准：HEAD 仍 2478119；审查跨视图 preset、年份行按钮化、重复触发与空值。**全部变更未提交**。

## 1. 变更范围

- Insights 年份按钮/事件；WarehouseView 透传；App 一次性 preset；MoviesView prop/emit/应用；CSS/文案；e2e +1

## 2. 审查发现

### 已处理

**[Medium][UX] 年份统计不可操作**
- Impact：看到年份后需手动切视图+选年份。
- Evidence：年份行是只读 div 条。
- Recommendation（已执行）：原生 button + `filter-year`；App preset；电影墙应用后清空。

**[Low][A11y] 点击条不可键盘操作**
- Impact：读屏/键盘用户无法下钻。
- Evidence：原为 `div`。
- Recommendation（已执行）：button、aria-label 含年份与目的、`focus-visible` 焦点环。

**[Low][Correctness] 重复点击同一年不触发**
- Impact：preset 不清空时第二次值相同，watch 不跑。
- Evidence：一次性 prop 若不消费会粘住。
- Recommendation（已执行）：应用后 emit `year-preset-consumed` → App 置 null；e2e 覆盖一次，逻辑可重复。

**[Low][A11y] 初版 aria-label 未包含年份行全部可见计数文本**
- Impact：axe `label-content-name-mismatch` 将年份按钮判为 serious。
- Evidence：全量 Web e2e 首轮 170 passed/1 failed；按钮 accessible name 只有「按 2023 年筛选电影墙」，可见文本还含 count/percent。
- Recommendation（已执行）：移除覆盖性 `aria-label`，保留可见文本作为 accessible name，用 `title` 提供操作说明；axe 复跑绿。

### 未修复（非阻断）

**[Optional][Feature] 题材/评分/类型分布不可下钻**
- Impact：仅年份闭环。
- Evidence：只给 years 行加按钮。
- Recommendation：需要多条件 preset 与「已应用筛选」提示；逐项再开。

**[Optional][State] preset 不持久化**
- Impact：刷新/再次进入 warehouse 不保留筛选项。
- Evidence：App ref 生命周期。
- Recommendation：若需要 URL hash 序列化另立 ADR。

**[Optional][UX] 无「已应用年份」提示**
- Impact：电影墙筛选面板关闭时用户只看到结果变少。
- Evidence：filters.year 设置但页面无 banner。
- Recommendation：需要时加临时 chip；当前筛选角标已有年份计数。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `WarehouseInsights.vue` | 已检查；无异常 | 年份行 button/aria/emit；其他行不变 |
| `WarehouseView.vue` | 已检查；无异常 | filter-year 透传 |
| `App.vue` | 已检查；无异常 | preset 设置/清空/切视图 |
| `MoviesView.vue` | 已检查；无异常 | prop/emit/watch/onYear |
| `warehouse.css` | 已检查；无异常 | 行按钮重置/焦点 |
| `locales.ts` | 已检查；无异常 | filterYear 三语 |
| `web-warehouse.spec.ts` | 已检查；无异常 | 2014→1 卡 |
| ADR-137/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 计数/口径同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；无新依赖/端口。
- 无敏感信息；数据来自已有 overview。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3835 passed**（1.1m） |
| server 子集 | **184 passed** |
| Web e2e | **171 passed**（9.6m；含 axe 无障碍扫描） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| year row button | overview byYear | App preset | e2e 2014 |
| MoviesView apply | filters.year | 服务端 year= | 1 卡 |
| consumed | App ref | 重复触发 | 逻辑可重复 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | 按钮/aria/重复触发 | 实现 |
| R2 | R1 后 | e2e | warehouse 3/3 |
| R3 | R2 后 | 全量 | unit 3835、server 184、e2e 171、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
