# umreview 报告 — 深度分析面板与 media 值域 v15（2026-12-12，round 5）

> 基准：HEAD 仍 2478119；审查 v15 迁移、overview 深度聚合、Web 面板/高分榜与组件提取。**全部变更未提交**。

## 1. 变更范围

- schema：`packages/database/src/migrations.ts`（v15）、`migrations.spec`、`web-records.spec`
- contracts：`packages/contracts/src/api-warehouse.ts`
- server：`warehouse/analytics.ts`、`server-api-warehouse.spec`
- web：`warehouse/{presentation.ts,WarehouseView.vue,WarehouseInsights.vue,locales.ts,warehouse.css}`、`web-warehouse-presentation.spec`、`web-warehouse.spec`、`web-ui-consumption.spec`
- 文档：ADR-124、AGENTS、CHANGELOG、local-stack-guide、QUALITY

## 2. 审查发现

### 已修复

**[Low][Gate] 高分榜整行使用原生 `<button>` 触发「零手写控件」守卫**
- Impact：`web-ui-consumption` 失败；整行点击面（海报+标题+元信息）用 `UiButton` 原语无法自然承载。
- Evidence：全量单测 RED（`WarehouseView.vue` native button）；白名单补 1 条并写明复合控件理由后绿。
- Recommendation（已执行）：白名单登记，理由与 PosterCard/TvSeriesBrowser 同口径；组件提取后归属 `WarehouseInsights.vue`。

**[Low][Gate] `WarehouseView.vue` 新增面板后 659 行 > 600**
- Impact：`size:check` 失败。
- Evidence：gate 输出；提取 `WarehouseInsights.vue` 后 530/139，size 绿。
- Recommendation（已执行）：深析面板 + 高分榜整体抽为子组件，父级只保留概览/检索/事件。

### 未修复（非阻断，记录待裁）

**[Optional][Data] 存量越界 year/runtime 不被 v15 扫描**
- Impact：这类行被更新 year/runtime 时触发器拒绝；与 v13/v14 的存量策略一致。
- Evidence：v15 只建索引/触发器；ADR-124 D1 注明。
- Recommendation：上线前跑一次 `SELECT ... WHERE year NOT BETWEEN 1800 AND 2200 OR runtime NOT BETWEEN 0 AND 10000` 审计；本轮不加 CLI。

**[Optional][Data] `topGenres` 对坏 JSON 行静默忽略**
- Impact：坏行不 500，但不出现在分析；v6 已有 `json_valid` 触发器，正常写入不会产生坏行。
- Evidence：SQL `CASE WHEN json_valid(genres)=1 THEN ... ELSE '[]'`。
- Recommendation：无需改；如要暴露坏行，可另做 data-audit。

**[Optional][Product] Top10/Top5 截断**
- Impact：长尾年份/题材不展示；概览响应体积可控。
- Evidence：SQL LIMIT 10/5；ADR-124 D2。
- Recommendation：需要完整分布时另开筛选/详情端点。

**[Optional][Performance] overview 固定 4 条额外聚合查询**
- Impact：本地毫秒级；不是 N+1（每请求固定数量）。
- Evidence：`byRating`/`byYear`/`topGenres`/`topRated` 各 1 条。
- Recommendation：无。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `packages/database/src/migrations.ts` | 已检查；无异常 | v15 只建索引/触发器；NULL 合法；UPDATE OF 两列 |
| `packages/contracts/src/api-warehouse.ts` | 已检查；无异常 | byRating 固定 11、topRated max5、year/genre 形状 |
| `apps/server/src/warehouse/analytics.ts` | 已检查；Optional（top10/坏 JSON） | 参数化/常量 SQL；JSON 双层 CASE 防坏行；rating/year/genre/topRated 口径稳定 |
| `apps/extension/tests/unit/database/migrations.spec.ts` | 已检查；无异常 | v15 数据保留/索引/边界/越界 |
| `apps/extension/tests/unit/server/server-api-warehouse.spec.ts` | 已检查；无异常 | 空库 11 档、种子四类聚合、topRated 标题/海报 |
| `apps/web/src/warehouse/presentation.ts` | 已检查；无异常 | 评分分母 totalMedia；year/genre max 归一；空数据 |
| `apps/web/src/warehouse/WarehouseView.vue` | 已检查；拆分后 530 行 | 深析面板移交子组件；搜索/事件/状态不变 |
| `apps/web/src/warehouse/WarehouseInsights.vue` | 已检查；无异常 | 多根 section 作为 grid 子项；高分榜 button 白名单；poster sanitize |
| `apps/web/src/warehouse/locales.ts` | 已检查；无异常 | 三语键集/ASCII；占位符 |
| `apps/web/src/warehouse/warehouse.css` | 已检查；无异常 | `.wh-top` 全宽；无字面字号/断点 |
| `apps/extension/tests/unit/web/web-ui-consumption.spec.ts` | 已检查；已修 | 复合按钮白名单归属 Insights |
| `apps/extension/tests/unit/web/web-warehouse-presentation.spec.ts` | 已检查；无异常 | 评分 11 档/分母、年份/题材归一、空数组 |
| `apps/web/tests/e2e/web-warehouse.spec.ts` | 已检查；无异常 | 评分 11/年份 2/题材空态/高分榜 2 与深链接 |
| `apps/web/tests/e2e/web-records.spec.ts` | 已检查；无异常 | schema v15 文案 |
| ADR-124 / AGENTS / CHANGELOG / guide / QUALITY | 已检查；无异常 | 口径/计数/说明同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除测试/应用代码；提取组件后 size 门禁通过。
- 无遗留端口；无新增依赖；无图表库。
- 无敏感信息；SQL 参数化/纯常量；题材/标题走文本插值，海报经 safeRecordUrl。
- gitignore 覆盖不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3815 passed**（1.2m） |
| server 子集 | **182 passed**（11.3s） |
| Web e2e | **166 passed**（8.8m） |
| 构建 / 15 门禁 | 全部 exit 0（size 提取后） |
| 真库升级 | v4 → v15：year 索引 + 2 meta 触发器，media 12 行保留 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| v15 触发器/索引 | year/runtime 契约 | 所有 media 写入 → migrations 测试 | 合法边界通过/越界拒绝；旧数据保留 |
| overview 深度字段 | ADR-124 D2 | contracts → analytics → web presentation → 面板 | server/表现层/e2e 三处口径一致 |
| 高分榜深链接 | open-media 事件 | App 切 movies + hash → 抽屉恢复 | e2e 点击后详情可见 |
| 组件提取 | 600 行门禁 | WarehouseView/Insights/size/consumption | 530/139；白名单归属正确 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 原生 button 白名单、WarehouseView 超行 | 全量单测 RED→GREEN；size 提取 |
| R2 | R1 后 | 提取 Insights + 白名单迁移 | warehouse e2e 2/2；unit 3815 |
| R3 | R2 后 | 全量回归 | server 182、web e2e 166、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
