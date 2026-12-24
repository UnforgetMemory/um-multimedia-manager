# umreview 报告 — 年代筛选与排序 UI（2026-12-12，round 15）

> 基准：HEAD 仍 2478119；审查 decade 查询、UI 聚合、年份排序 UI。**全部变更未提交**。

## 1. 变更范围

- contracts/repo：`decade`；Web filters/signature/buildQuery/API/Dialog/Panel/View；三语
- 测试：server facets、server-filter 签名、year e2e
- 文档：ADR-133 等

## 2. 审查发现

### 已修复（e2e 抓到）

**[High][Correctness] Web `buildQuery` 有 decade，但 `api.fetchMedia` 未拼 `decade` 参数**
- Impact：UI 下拉显示 2010–2019，列表仍是全库（2 条）；年代筛选完全无效。
- Evidence：e2e decade 断言 RED（卡片 2 而非 1）；请求日志 URL 无 `decade`。
- Recommendation（已执行）：`api.ts` fetchMedia 补 `if (query.decade) params.set('decade', ...)`；e2e 后绿。

**[Medium][Correctness] server-filter 签名未含 decade 时 UI 不重取**
- Impact：新增筛选不触发 reload 的隐患。
- Evidence：签名串只有 year；单测已覆盖 5 段。
- Recommendation（已执行）：签名追加 decade；签名/A→B→A 单测同步。

**[Low][Test] 年份排序仅 server 测试，无 UI 选择路径**
- Impact：Web sort 选项映射未 e2e。
- Evidence：`sortOptions` 单测 + server sort；UI 未选。
- Recommendation（已执行）：year e2e 增加选择「年份」并断言 2023 在前。

### 未修复（非阻断）

**[Optional][UX] decade 与 year 可同时设置**
- Impact：交集可能为 0；用户需理解两者叠加。
- Evidence：无互斥/清空逻辑。
- Recommendation：如反馈困惑，可设置其一时清另一项。

**[Optional][UX] 年代选项依赖 facets/entries 年份**
- Impact：无年份条目/空库无年代选项。
- Evidence：聚合自 years。
- Recommendation：可加固定年代选项；当前避免空选项噪声。

**[Optional][Perf] decade 查询用 year 范围**
- Impact：v16 `kind+year` 索引对 `year >= ? AND year < ?` 可用；无新索引。
- Evidence：repo SQL。
- Recommendation：数据量大时看 EXPLAIN；暂不建新索引。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| contracts `api-media.ts` | 已检查；无异常 | decade 倍数 refine |
| `media-repository.ts` | 已检查；无异常 | 参数化范围；year 索引 |
| `api.ts` | 已检查；**修 High** | 补 decade 查询串 |
| `use-media-filters/server-filters/library.ts` | 已检查；已修 | decade 签名/query |
| `MediaFilterDialog/Panel` | 已检查；无异常 | 年代 options/emit/model |
| `MoviesView.vue` | 已检查；无异常 | init/onDecade/event |
| locales | 已检查；无异常 | decade 两键三语 |
| server facets test | 已检查；无异常 | 2010 命中/2015 400 |
| year e2e | 已检查；无异常 | 年代 + 排序 |
| ADR-133/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 口径/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；无新依赖/端口。
- 调试 console/请求监听已移除。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3834 passed**（1.2m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（9.6m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| decade 契约/SQL | year 索引 | API → UI | 2010 命中/2015 400 |
| FE 参数 | buildQuery | fetchMedia | 修复漏发 |
| 年代 UI | facets/fallback years | 下拉 | 2010s/2020s e2e |
| 排序 UI | sort=year | e2e | 2023 在前 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | decade 漏发、签名、排序 UI | 修 API/e2e 绿 |
| R2 | R1 后 | 签名测试 | 5 段签名通过 |
| R3 | R2 后 | 全量 | unit 3834、server 184、e2e 170、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
