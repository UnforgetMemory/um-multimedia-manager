# ADR-132 筛选降级与年份排序

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-127/128（facets）、ADR-059（服务端筛选）
- 范围：`apps/web/src/movies/{facet-fallbacks.ts,MediaFilterDialog.vue,use-media-filters.ts,mock.ts}`、`packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`

## 背景

1. ADR-127/128 把年份/题材选项切到 server facets，但 **dev mock 无 facets 端点**、且真实端点失败时筛选面板会变空——本地开发/短时故障体验退化。
2. 列表只有 updated/title/rating 排序，没有按发行年份浏览。

## 决策

### D1 facets 降级：服务端优先，entries 兜底

- `MediaFilterDialog` 继续用 `useMediaFacets` 拉全库 facets；
- 若 `facets.years` 为空 → `fallbackYearOptions(entries)`（已加载 entries 去重/倒序）；
- 若 `facets.genres` 为空 → `fallbackGenreOptions(entries, selected)`（Top14 + 已选保留，旧客户端逻辑的唯一保留处）；
- **只在 facets 为空时生效**：真实 server 正常时仍全库口径，不退回分页局部统计。
- 兜底也有边界：dev mock 新增/删除条目后 dialog 重开基于当前 entries；跨页长尾仍不可见（dev 可接受）。

### D2 `sort=year`

- 契约 sort 枚举 + `year`；仓储 `ORDER BY year IS NULL, year DESC, id ASC`（未知年份最后，id 决胜）。
- Web 排序选项「年份」，三语；不改筛选面/角标。
- 与 `year=` 精确筛选正交；`year` 索引 v15/v16 可服务。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 为 dev mock 建独立 facets 端点 | 需 mock 单例/状态同步；兜底足够且不增主包 |
| 用 entries 兜底替代 facets | 会重新引入分页漏项；仅空时降级 |
| 年份区间控件 | 仍需 `yearFrom/yearTo` 与双输入校验；先 exact + sort |
| 排序按 decade | 非必要；year 排序已可浏览 |

## 影响

- 筛选 Modal 多 2 个纯函数依赖（懒加载 chunk）；主包不变。
- `sort=year` 新增；旧消费者默认 updated 不受影响。
- 服务端 facets 失败时不再空面板（有 entries 即可操作）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 降级纯函数 | `web-facet-fallbacks.spec` 2 例：年份去重/倒序、题材 Top14+已选保留/空串 |
| 排序 | `server-api-media-facets.spec`：`sort=year` 依次 2023/2019/2014 |
| 面板 | `web-movies-year.spec` + `web-media-kinds.spec` 仍绿 |
| 预算 | bundle 3/3；主包未增 |
| 回归 | 单元 **3834/3834**；server **184/184**；Web e2e **170/170**；type-check/构建/bundle/15 门禁绿 |
