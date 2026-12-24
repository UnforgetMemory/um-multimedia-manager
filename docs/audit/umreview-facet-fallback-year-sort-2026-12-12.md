# umreview 报告 — 筛选降级与年份排序（2026-12-12，round 14）

> 基准：HEAD 仍 2478119；审查 facets 兜底、`sort=year`、预算/测试。**全部变更未提交**。

## 1. 变更范围

- `facet-fallbacks.ts`、`MediaFilterDialog.vue`、`use-media-filters.ts`、`mock.ts`
- contracts/repo `sort=year`；fallback/sort 测试；ADR-132

## 2. 审查发现

### 已处理

**[Medium][UX] dev mock/facets 失败时筛选面板空**
- Impact：`npm run web` 默认 mock 没有 facets 端点，年份/题材下拉为空；端点短时故障同样。
- Evidence：ADR-127/128 依赖 facets；mock 无端点。
- Recommendation（已执行）：facets 为空时从已加载 entries 兜底（年份倒序、题材 Top14+已选），facets 正常仍优先全库。

**[Low][Correctness] fallback 不能污染全库口径**
- Impact：若总是 entries，退回分页局部统计（ADR-059 漏项）。
- Evidence：Dialog 先判断 `facets.years/genres.length`。
- Recommendation（已执行）：只在 facets 空时兜底；单测钉住纯函数。

**[Low][Feature] 列表无年份排序**
- Impact：无法按发行年浏览。
- Evidence：sort 枚举只有 updated/title/rating。
- Recommendation（已执行）：契约/repo/web/mock 增加 year；未知年份最后，id 决胜；server 测试 2023/2019/2014。

### 未修复（非阻断）

**[Optional][UX] fallback 只覆盖已加载页**
- Impact：dev/故障时跨页长尾年份/题材仍不可见。
- Evidence：entries 来自当前分页。
- Recommendation：dev 可接受；真实 server 正常时走 facets。

**[Optional][Test] 未加 UI 选择「年份」排序的 e2e**
- Impact：Web sort 选项映射只由单测/repo 覆盖，UI 选择路径无 e2e。
- Evidence：`sortOptions` 单测 + server sort 测试；选项渲染由既有筛选 e2e 间接覆盖。
- Recommendation：下一轮可补一条 UI 排序断言。

**[Optional][UX] 无年份区间**
- Impact：只能单年或年度排序。
- Evidence：exact year + sort。
- Recommendation：真实需求再上 yearFrom/yearTo。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `facet-fallbacks.ts` | 已检查；Optional（局部） | 年份去重倒序；题材 Top14+已选；空串忽略 |
| `MediaFilterDialog.vue` | 已检查；无异常 | facets 优先/空兜底；entries prop |
| `use-media-filters.ts` | 已检查；无异常 | sort 四档 + year 标签 |
| `mock.ts` | 已检查；无异常 | year 排序 null 最后 |
| `media-repository.ts` | 已检查；无异常 | `year IS NULL, year DESC, id` |
| contracts | 已检查；无异常 | sort enum |
| fallback/server tests | 已检查；无异常 | 2+1 断言 |
| ADR-132/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 口径/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用代码；无新依赖/端口。
- fallback 纯函数在 app-local（单消费者），无共享层误用。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3834 passed**（1.1m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（9.2m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |
| 预算 | bundle 3/3；主包未增 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| fallback | facets 空 | Dialog options | 全库优先/局部兜底 |
| sort=year | 契约 | repo → API → UI/mock | 未知年份最后 |
| tests | 纯函数/server | unit/e2e | 覆盖 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | fallback/排序缺失 | 纯函数 + sort |
| R2 | R1 后 | 测试/预算 | unit 3834；bundle 3/3 |
| R3 | R2 后 | 全量 | server 184、e2e 170、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
