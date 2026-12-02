# ADR-062: `App.vue` 拆壳 —— 记录视图整体搬到 `records/RecordsView.vue`

- **日期**: 2026-12-01
- **状态**: Accepted（`App.vue` **502 → 180 行**；`records/RecordsView.vue` 351 行；无行为变化）
- **前置**: ADR-057（`useRecordsQuery`）、ADR-059（`useMediaLibrary`，同系列）、ADR-032（电影模块为默认视图）
- **范围**: `apps/web/src/App.vue`、`apps/web/src/records/RecordsView.vue`（新）、`apps/web/src/records-view.ts`（拆出无 health 依赖的工厂）

## 背景

前几轮把记录视图的**逻辑**抽空了（`useRecordsQuery` = 筛选/分页/竞态，`createRecordsViewData` = 取数编排），
但 `App.vue` 里还留着记录视图的**整段模板**（约 160 行）与配套状态（stores/activeStore/selected/exporting/
error、表头、插槽、导出、`/` 快捷键、Intl 日期格式化），合计 502 行。

结果是 App 同时扮演三个角色：**外壳**（顶栏/视图路由/主题/语言）、**记录视图**、以及电影视图的宿主。
每次改记录视图都要碰外壳文件，反之亦然 —— 「统一组件化」在这里的落点就是：**一个文件只做一件事**。

## 决策

### D1 记录视图成为一个真组件（自带逻辑，不是 20 个 props 的哑组件）

`records/RecordsView.vue` 自己拥有：`stores` / `activeStore` / `error` / `selected` / `exporting`、
`useRecordsQuery`、`createRecordsData`、表头与单元格插槽、导出、Intl 日期格式化、`/` 快捷键。

- 若改用「props 进、events 出」的哑组件，需要传递 20 个 props + 8 个事件 —— 那是把耦合藏起来而不是消掉；
- 组件只在 `view === 'records'` 时挂载，因此 `/` 快捷键**不需要**再判断当前视图（App 里那句
  `if (view.value !== 'records') return` 随之消失）。

### D2 `/health` 归外壳，记录视图不再取它

`createRecordsViewData` 原本把「health + stores + records」绑在一起，因为两者曾被同一个 `bootstrap()`
驱动。拆分后职责变清楚：顶栏在线徽章只属于外壳。

因此在 `records-view.ts` 里**新增** `createRecordsData`（无 health 依赖，只取库列表 + 首库记录），
并把 `createRecordsViewData` 改为基于它组装的薄壳（保留给「一个入口两样都要」的调用方与其既有单测）。

### D3 外壳只剩四件事

`App.vue`（180 行）现在只做：顶栏（视图切换 / 在线徽章 / 语言 / 主题）、视图路由与持久化偏好、
`/health` 探针、toast 宿主。`view` 的 `Transition` 保持不变，`RecordsView` / `GalleryView` / `MoviesView`
三者互不依赖。

### D4 刻意不做

- **不**顺手把 `GalleryView` 也拆：它是 dev-only 画廊（598 行），不参与产品路径，优先级低。
- **不**改任何用户可见行为：模板逐字搬移（含 `sr-only` 播报、`aria-keyshortcuts`、链接 `rel` 与
  无障碍名），只把 `bootstrap()` 的重试换成 `loadRecordsData()`（health 失败不再由记录横幅承担）。
- **不**在 App 里保留 `RecordDetailDialog` 的声明：它随记录视图一起去 `RecordsView`。

## 验证

| 项                                   | 结果                                                                                                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `App.vue`                            | **502 → 180 行（−322）**                                                                                                                                         |
| `records/RecordsView.vue`            | 351 行（模板 ~160 + 脚本 ~190，逻辑全在组合式函数里）                                                                                                            |
| 记录相关 web e2e                     | ✅ **37 passed（2.4m）**：records / filter-consistency / pagination / api-failures / empty-states / url-safety / search-race / error-states / export / deep-link |
| 全量 web e2e                         | 见当轮收口（156 用例）                                                                                                                                           |
| `type-check` / `lint` / `size:check` | ✅ 0 / 0 / PASS                                                                                                                                                  |
| `web:build`                          | ✅ exit 0                                                                                                                                                        |

## 风险与剩余

1. `createRecordsData` 与 `createRecordsViewData` 并存：前者是后者的一半，文档里已写明「何时用哪个」；
   若将来没有调用方需要合并版，应删掉包装（当前它的既有单测仍覆盖组合语义）。
2. `error` 现在只属于记录视图：health 探针失败**不再**在记录页显示横幅，只表现为顶栏徽章离线。
   这是刻意的职责收敛，但属于用户可见的细微变化——已在 ADR 记录；若产品要求「记录页也提示服务不可达」，
   应让 RecordsView 订阅 `health`（作为 prop 传入）而不是重新引入共享 error。
3. `App.vue` 仍是 180 行且含 `view` 的 `Transition` 与持久化；`GalleryView`（598）/`MoviesView`（522）
   是剩余的大文件，前者 dev-only、后者已高度模块化。
