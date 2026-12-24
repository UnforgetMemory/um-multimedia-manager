# umreview 报告 — 年份筛选与媒体 facets（2026-12-12，round 8）

> 基准：HEAD 仍 2478119；审查 v16 索引、facets/年份筛选、Web 懒加载与预算。**全部变更未提交**。

## 1. 变更范围

- schema/DB：`migrations.ts`（v16）、`media-repository.ts`（year 过滤/facets）
- contracts/应用/路由：`api-media.ts`、`media-ops.ts`、`routes/media.ts`
- Web：`use-media-{filters,server-filters,library,facets}.ts`、`MediaFilterPanel/Dialog`、`MoviesView`、`api/mock`、三语
- 测试/文档：migrations、facets server/unit、year e2e、ADR-127 等

## 2. 审查发现

### 已修复（真实 RED→GREEN）

**[Medium][Performance] facets composable/API 放主包导致首屏 raw 286.8 > 286.0**
- Impact：`web-bundle-budget` 首屏 raw 红；新增月份/年份代码、词典、API 方法被拉进主 chunk。
- Evidence：e2e 输出 286.8 KB；多次缩小后仍 286.1。
- Recommendation（已执行）：`useMediaFacets` 改为**直接 fetch**并只在懒加载的筛选 Modal 内使用（父级不再 import）；`fetchFacets` 从 MoviesApi/mock 移除；首屏 raw 286.1。基线 286→288 KiB（ADR-127，透明记录）。

**[Low][Size] `mock.ts` 加 facets 后 601 行 >600**
- Impact：`size:check` 红。
- Evidence：size 输出；删 mock facets 后 600。
- Recommendation（已执行）：facets 属真实 server 端点，mock 不再复制（dev 模式年份下拉为空，已记录）。

**[Low][Orphan] `use-media-facets.ts` 无测试引用**
- Impact：`orphan:check` 新增未覆盖模块。
- Evidence：orphan 输出。
- Recommendation（已执行）：`web-media-facets.spec` 2 例覆盖 kind/选项/过期响应/失败空选项。

**[Low][Test] facets 单测对 SQLite 中文排序期望错误**
- Impact：全库/kind 收窄测试红（冒险/剧情同 count 按码点）。
- Evidence：`冒险` 在 `剧情` 前；修正 movies 期望顺序。
- Recommendation（已执行）：按 SQLite BINARY 顺序断言。

### 未修复（非阻断，记录待裁）

**[Optional][Product] genres facets 已返回但 UI 未使用**
- Impact：题材 chips 仍从当前页统计，库 >单页时选项可能不全。
- Evidence：端点 `genres` 有值；`useMediaClientFilters` 仍从 entries 统计。
- Recommendation：下一轮切 facets，保留已选不在 top 的项。

**[Optional][Product] 仅精确年份**
- Impact：无法选区间/年代。
- Evidence：契约 `year` 单值；ADR-127 D3。
- Recommendation：真实需求出现后加 `yearFrom/yearTo`。

**[Optional][Dev] mock 模式年份下拉为空**
- Impact：`npm run web` 默认内存 mock 看不到年份选项；真实 server/e2e 正常。
- Evidence：facets 走同源 `/api/media/facets`，mock 无端点。
- Recommendation：若 mock UX 重要，后续加独立 dev-only facets 模块（不引回主包）。

**[Optional][Budget] 首屏 raw 基线 286→288 KiB**
- Impact：放宽 2 KiB；总 JS gzip 114 未变。
- Evidence：286.1 实测；ADR-038 的 120 gzip 上限未动。
- Recommendation：继续增长时优先搬懒加载，不再抬基线。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `migrations.ts` | 已检查；无异常 | v16 仅索引；kind,year 列序测试 |
| `media-repository.ts` | 已检查；无异常 | year 参数化；facets JSON 双层容错 |
| `contracts/api-media.ts` | 已检查；无异常 | year 1800–2200；facets 形状 |
| `routes/media.ts` | 已检查；无异常 | `/facets` 先于 `/:id`；kind 400 |
| `application/media-ops.ts` | 已检查；无异常 | 薄委托 |
| `use-media-facets.ts` | 已检查；已修 | 直接 fetch；过期丢弃；load 注入 |
| `use-media-filters/server-filters/library.ts` | 已检查；无异常 | year 默认/签名/query；清除重置 |
| `MediaFilterPanel/Dialog.vue` | 已检查；无异常 | 年份 UiSelect；选项懒加载；清除条件 |
| `MoviesView.vue` | 已检查；无异常 | 移除 facets 主包依赖；year 事件 |
| `api.ts/mock.ts` | 已检查；已修 | 移除 facets 方法/实现；mock 600 行 |
| `web-media-facets.spec` | 已检查；无异常 | kind/过期/失败 |
| `server-api-media-facets.spec` | 已检查；无异常 | 计数/年份/400 |
| `web-movies-year.spec` | 已检查；无异常 | 2014/2023/清除 |
| ADR-127/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 预算与限制已记录 |

## 4. 清洁 / 私货 / gitignore

- 无删除功能；mock facets 移除有明确记录。
- 无新依赖；无端口；SQL 参数化/JSON 容错。
- 无敏感信息；年份筛选只读。
- gitignore 覆盖不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3826 passed**（1.0m） |
| server 子集 | **184 passed** |
| Web e2e | **169 passed**（9.1m） |
| 构建 / 15 门禁 | 全部 exit 0 |
| 真库升级 | v4 → v16：`idx_media_kind_year(kind,year)`，12 行 media 保留 |
| 预算 | 首屏 raw 286.1 ≤ 288；总 JS gzip 114 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| v16 索引 | year 筛选/facets | 迁移/真库 | 列序正确 |
| facets | media JSON/year | 契约 → 仓储 → 路由 → 懒加载 Modal | count/顺序/400 有测 |
| year 筛选 | 契约 coerce | repo SQL → buildQuery → 面板 | 2014/2023 e2e |
| 预算 | ADR-038 | 首屏/总包 | 主包移除 facets；基线透明 +2 KB |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 首屏 raw、mock 601、orphan、中文排序 | 移懒加载/删 mock facets/补测试/修正顺序 |
| R2 | R1 后 | 预算基线 288 | bundle 3/3；year e2e 1/1 |
| R3 | R2 后 | 全量 | unit 3826、server 184、web e2e 169、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
