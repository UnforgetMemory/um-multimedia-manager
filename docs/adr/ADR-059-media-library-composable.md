# ADR-059: 电影墙的库装载抽成 `useMediaLibrary`

- **日期**: 2026-12-01
- **状态**: Accepted（`MoviesView.vue` **593 → 525 行**；追加分页/过期响应/失败态首次有单测）
- **前置**: ADR-057（`useRecordsQuery`）、ADR-058（`useMovieEditSession`）——同一「应用层组合式函数」模式的第三个
- **范围**: `apps/web/src/movies/use-media-library.ts`（新）、`apps/web/src/movies/MoviesView.vue`、`apps/extension/tests/unit/web/web-media-library.spec.ts`（新）、`AGENTS.md`（e2e 产物纪律）

## 背景

`MoviesView.vue` 抽出 `App.vue`/`MovieDetail.vue` 之后成了第二个贴门禁的文件（593 行）。它已经把
深链、筛选、客户端筛选、服务端筛选、选中态、保存动作、标注动作、创建编排都拆成了模块，
**只剩「库数据装载」还内联**——约 90 行，且是三条历史 bug 的现场：

| 逻辑            | 曾经的 bug                                                               |
| --------------- | ------------------------------------------------------------------------ |
| `mode='append'` | offset 分页 + 并发写入让窗口重叠 → 行重复；超过 200 部的库被**静默截断** |
| 请求序号守卫    | 搜索连打/快速切筛选，慢的旧响应后到覆盖新结果                            |
| 失败态          | 取不到数据时表格/墙面显示「还没有电影」（把失败说成空库）                |

这些行为此前**只有 e2e** 覆盖（`web-search-race` / `web-empty-states` / `web-ui-error-states`），
而竞态在浏览器里只能靠人为延迟制造。

## 决策

### D1 抽出 `useMediaLibrary(deps)`

拥有：`entries` / `total` / `libraryStats` / `marks` / `loading` / `loadingMore` / `canLoadMore`，
以及 `loadEntries(mode)` / `loadMore()` / `refreshStats()` / `loadMarks()` / `retry()`。

- `api`、`filters`（reactive）、`describe` 注入；`error` 由调用方持有——它与「创建条目」共用同一条横幅；
- **`setLoadedHook(fn)`** 而不是构造参数：`useMediaServerFilters` 需要 `loadEntries`，而 `loadEntries`
  成功后需要把「服务端筛选已生效」标记回传，两者互相依赖；用 setter 打破环，避免把筛选器也搬进来；
- 语义逐字保留（`LIBRARY_PAGE_SIZE=200`、append 用 `mergeMediaEntries`、失败时 `replace` 清空 /
  `append` 保留、统计失败静默、只有最新 ticket 收尾 loading）。

### D2 单测钉住三条历史 bug 形态（10 例）

| 用例                   | 钉住的行为                                                            |
| ---------------------- | --------------------------------------------------------------------- |
| 首屏取数               | 查询串 `kind/sort/limit=200/offset=0`；写 entries/total/stats         |
| 筛选按需进串           | 空值不带键（`q`/`status`/`markIds`/`minRating`；`genres` 为空则缺席） |
| **追加按 id 合并**     | 第二页与第一页重叠时 `['a','b','c']`（不出现重复 b）；`offset=2`      |
| `canLoadMore` 按 total | 本页只有 1 行但 total=500 → 仍可加载                                  |
| **过期响应丢弃**       | 慢的旧请求后到不覆盖新结果，且不会把 loading 重新打开                 |
| **replace 失败清空**   | entries/total/stats 归零 + 错误横幅（不得显示成空库）                 |
| **append 失败保留**    | 已加载行不丢，只写错误                                                |
| 统计失败静默           | hero 保留旧值，不污染错误横幅                                         |
| 加载完毕钩子           | 只在成功时触发（失败不标记筛选已生效）                                |
| `retry`                | 清错误 + 同时重拉标注与影片                                           |

**bite 双证**：①把 append 改成 `[...前, ...后]` → 合并用例红（其余 9 绿）；②删掉 `ticket.isCurrent()`
检查 → 过期响应用例红（其余 9 绿）。

### D3 `AGENTS.md` 补「e2e 跑构建产物」纪律

上一轮真实踩过：`apps/web` 的 e2e 由 `vite preview` 消费 `dist/`，改完源码直接跑会得到「改前也红」的
假结论。现在写在质量门禁段（会被人每天看到的地方），本轮所有 e2e 都先 `web:build`。

### D4 刻意不做

- **不**把「创建条目会话」一起搬：它有自己的 operationId 重试语义，混进来会让库装载变成杂货铺。
- **不**把 `useMediaServerFilters` 收进库模块：筛选器是策略层（哪些字段触发重取），装载是数据层；
  用 `setLoadedHook` 保持单向依赖更清楚。
- **不**改任何用户可见行为：wall 相关 e2e **36 passed**、全量 web e2e 见收口。

## 验证

| 项                | 结果                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `MoviesView.vue`  | **593 → 525 行（−68）**                                                                                                             |
| 新单测            | ✅ **10 passed**                                                                                                                    |
| bite              | ✅ 合并失效 → 1 failed/9 passed；过期响应检查失效 → 1 failed/9 passed                                                               |
| wall 相关 web e2e | ✅ **36 passed（85.8s）**：movies / empty-states / search-race / error-states / filter-consistency / pagination / media-kinds / cls |
| 全量              | 见当轮收口（type-check / unit / 18 门禁 / build / web:build / web:e2e）                                                             |

## 风险与剩余

1. `filters` 以 reactive 对象注入并**按引用读取**：调用方不得替换整个对象（只会原地改字段，现状即如此）。
2. `setLoadedHook` 是可变钩子，理论上可被多次覆盖；当前只有一个调用方，注释已写明用途。
3. `App.vue`（502）/ `GalleryView.vue`（598）仍贴门禁；后者是 dev-only 画廊，优先级低于业务组件。
