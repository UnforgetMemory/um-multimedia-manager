# umreview 报告 — 题材 facets 驱动筛选（2026-12-12，round 9）

> 基准：HEAD 仍 2478119；审查题材选项从 entries 切到 facets、客户端统计移除。**全部变更未提交**。

## 1. 变更范围

- web：`MediaFilterDialog.vue`（facets 生成 Top14 + 已选）、`use-media-client-filters.ts`（去 entries/genreOptions）、`MoviesView.vue`（去 prop）
- 测试：`web-media-filters.spec`（移除 entries 统计断言）
- 文档：ADR-128、AGENTS、CHANGELOG、QUALITY

## 2. 审查发现

### 已修复

**[Medium][Correctness] 题材选项仍从已加载页统计，>200 条库选项缺失**
- Impact：筛选面板看不到未加载页的题材；计数为局部页值；与 ADR-059/127 的口径不一致。
- Evidence：`useMediaClientFilters` 遍历 `entries.value`；库分页 200/页。
- Recommendation（已执行）：Dialog 用 `facets.genres`（全库、按 kind）生成 Top14，已选不在 Top14 保留；移除客户端统计。

**[Low][Dead code] `useMediaClientFilters` 仍要求 entries / 返回 genreOptions**
- Impact：第二事实源，主包多一份统计代码；测试把旧实现当契约。
- Evidence：仅 Dialog 使用 genreOptions；移除后无消费方。
- Recommendation（已执行）：API 去掉 entries 与 genreOptions；测试只断言标签/评分/清空/切 kind 重置。

### 未修复（非阻断）

**[Optional][Dev] mock 模式 facets 为空**
- Impact：`npm run web` 默认 mock 看不到题材/年份选项。
- Evidence：facets 走同源端点；ADR-127 已记录。
- Recommendation：如需要，另建 dev-only facets 数据模块，勿拉回主包。

**[Optional][UX] Top14 截断**
- Impact：第 15+ 题材不显示（除非已选中）。
- Evidence：`slice(0,14)`。
- Recommendation：需要时加「更多题材」展开。

**[Optional][Perf] 打开 Modal 才请求 facets**
- Impact：首次打开筛选有请求延迟；之后随 kind 变化刷新。
- Evidence：`useMediaFacets` 在 Dialog setup 中挂载。
- Recommendation：可缓存 facets（本地 session）；当前本地毫秒级，无必要。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `MediaFilterDialog.vue` | 已检查；无异常 | facets Top14 + 已选；yearOptions 同源 |
| `use-media-client-filters.ts` | 已检查；已修 | 无 entries/genreOptions；标签/评分/清空保留 |
| `MoviesView.vue` | 已检查；无异常 | 不再向 Dialog 传 genreOptions |
| `web-media-filters.spec.ts` | 已检查；已修 | 移除 entries 统计断言 |
| `web-media-kinds.spec.ts` | 已检查；无异常 | 题材/评分/商品筛选仍绿 |
| `web-movies-year.spec.ts` | 已检查；无异常 | 年份筛选仍绿 |
| ADR-128 / AGENTS / CHANGELOG / QUALITY | 已检查；无异常 | 口径同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除测试；移除的是死统计代码。
- 无新依赖/端口；无敏感信息。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3826 passed**（1.2m） |
| server 子集 | **184 passed** |
| Web e2e | **169 passed**（9.1m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |
| 预算 | 首屏 raw 基线内；总 JS gzip 114 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| facets 题材选项 | `/api/media/facets` | Dialog chips → filters.genres → SQL | 全库计数；已选保留 |
| 移除 entries 统计 | ADR-059 口径 | useMediaClientFilters API/测试 | 单一事实源 |
| 懒加载 | ADR-038 | Modal chunk | 首屏不回归 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 客户端统计二源、死 API | 切 facets/移除 entries |
| R2 | R1 后 | 单测/尺寸/预算 | unit 3826；size PASS；bundle 3/3 |
| R3 | R2 后 | 全量 | server 184；web e2e 169；15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
