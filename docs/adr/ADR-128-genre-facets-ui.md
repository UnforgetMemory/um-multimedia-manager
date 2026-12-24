# ADR-128 题材 chips 改由服务端 facets 驱动

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-059（服务端筛选）、ADR-127（facets 端点）
- 范围：`apps/web/src/movies/{MediaFilterDialog.vue,use-media-client-filters.ts,MoviesView.vue}`

## 背景

ADR-127 已让年份选项来自 `/api/media/facets`，但题材 chips 仍由 `useMediaClientFilters` 从**已加载 entries** 统计。库超过单页（200）时：

- 未加载页才出现的题材不会出现在筛选面板；
- 切换 kind/筛选后选中题材可能不在新统计的 Top14，被「保留已选」逻辑兜住，但计数仍是当前页的局部值。

这与 ADR-059 修过的「客户端对已加载页过滤导致漏项」同源，只是发生在**选项**而非过滤本身。

## 决策

### D1 题材选项由 facets 生成

`MediaFilterDialog` 在懒加载 chunk 内使用 `useMediaFacets`（ADR-127）：

```ts
const counts = new Map(facets.genres.map(g => [g.genre, g.count]));
const top = [...facets.genres].sort(count desc, name asc).slice(0, 14);
for (const selected of filters.genres)
  if (!top.some(x => x.value === selected)) top.push({ value: selected, count: counts.get(selected) ?? 0 });
```

- 计数是**全库（当前 kind）**真实条数，不是当前页局部计数；
- Top14 控制面板高度；
- 已选但不在 Top14 的项保留（否则「筛选生效但 chip 消失」）——与旧客户端逻辑同契约。

### D2 移除客户端题材统计

- `useMediaClientFilters` 不再接收 `entries`、不再计算 `genreOptions`；只保留标签/评分门槛/清空/切换。
- `MoviesView` 不再把 `genreOptions` 传给 Dialog；Dialog 自己从 facets 计算，**不把 facets 代码拉回主包**。
- 服务端过滤本身仍由 `genres` query（SQL `json_each`）承担，不因选项来源变化。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 主包拉 facets 供 chips | 首屏预算已紧（ADR-127 刚调到 288 KiB raw）；筛选 Modal 懒加载最合适 |
| 服务端返回「当前筛选后的 facets」 | 需要为每个筛选组合重算；当前按 kind 已足够，选中项保留兜底 |
| 保留客户端统计作为 fallback | 会形成第二事实源并继续漏项；真实 server 必须可用 |
| 把 14 改为「全部题材」 | 长尾题材面板会过长；Top14 + 已选保留已覆盖操作 |

## 影响

- 题材 chips 计数/选项来自全库 facets；>200 条库不再缺选项。
- `useMediaClientFilters` API 变小；单测删除 entries 统计断言。
- dev mock 模式 facets 仍为空（与年份同一限制，ADR-127 记录）；真实 server/e2e 正常。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 题材筛选仍生效 | `web-media-kinds.spec`：科幻/剧情/评分/清除/商品分类全绿 |
| 年份 + facets | `web-movies-year.spec` 绿 |
| 单测 | `web-media-filters.spec` 不再依赖 entries；facets composable 覆盖过期/失败 |
| 预算/尺寸 | `web-bundle-budget` 3/3；size PASS |
| 全量 | 单元 **3826/3826**；server **184/184**；Web e2e **169/169**；type-check/构建/15 门禁绿 |
