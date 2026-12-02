# ADR-058: 电影详情抽屉的编辑会话抽成 `useMovieEditSession`

- **日期**: 2026-12-01
- **状态**: Accepted（`MovieDetail.vue` **599 → 464 行**；脏数据闸门 / 域校验 / CAS 首次有单测）
- **前置**: ADR-057（`useRecordsQuery`，同一模式的先例）、ADR-049（应用层 composable 允许单消费者但必须 `use-*.ts` 且与消费者同目录）
- **范围**: `apps/web/src/movies/use-movie-edit-session.ts`（新）、`apps/web/src/movies/MovieDetail.vue`、`apps/extension/tests/unit/web/web-movie-edit-session.spec.ts`（新）

## 背景

`MovieDetail.vue` 是 599 行（第 21 轮把 `App.vue` 从 598 降下来后，它成了最贴 600 行门禁的文件）。
其中「编辑会话」是**唯一出过静默数据丢失 bug** 的区域，约 175 行：

| 逻辑     | 曾经的真实 bug                                                                      |
| -------- | ----------------------------------------------------------------------------------- |
| 关闭闸门 | 编辑态按 Escape **静默丢弃**用户修改                                                |
| 域校验   | `type=number` 允许越界/小数，旧 `numOrNull` 会静默取整或吞成 null，用户以为保存成功 |
| CAS 保存 | `expectedVersion` 必须取读侧版本；冲突时要以 `conflict` 呈现而不是当普通错误        |

这些行为此前**只有 e2e** 覆盖（`web-confirmations` 的 409、`web-api-failures`、`web-movies-keyboard` 的焦点回归），
而它们本质是**纯状态机**：给定条目 + 表单改动 + api 响应，输出是确定的。

## 决策

### D1 抽出 `useMovieEditSession(deps)`

拥有：`mode` / `form`（reactive）/ `attempted` / `yearError` / `runtimeError` / `saving` /
`confirmSave` / `pendingDiscard` / `conflict` / `isDirty`，以及 `startEdit` / `requestClose` /
`requestCancelEdit` / `discardChanges` / `requestSave` / `performSave` / `loadConflictCurrent`。

- **依赖注入**：`api`、`entry`、`error`（与打标/观看状态共用错误横幅）、`t`、`describe`、`pushToast`，
  以及四个副作用回调 `onEnterEdit` / `onExitEdit` / `onClose` / `onUpdated` / `onSaved`；
- **焦点策略留在组件**：`focusEditButton` / `focusFirstField` / `onModeSettled` 依赖 DOM id
  （`#mv-title`）与视图过渡，抽进去只会把 DOM 细节渗进状态机；组件通过回调在正确时机聚焦；
- `requestSave()` 返回**具名结果** `'confirm' | 'saving' | 'invalid-year' | 'invalid-runtime'`
  而不是布尔：组件据此把焦点移到出错字段（`#mv-year` / `#mv-runtime`），而「正在保存」不抢焦点；
- 模板零改动：desugar 出来的名字与模板原有引用一致（`yearError` / `pendingDiscard` / `performSave` …）。

### D2 单测钉住四条「历史 bug 形态」（9 例）

| 用例                            | 钉住的行为                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| 进入编辑装载表单 + 脏标记       | 字段归一（`year` 字符串、`genres` 用 `、` 连接）、`isDirty` 从 false → true                    |
| **脏数据时关闭/取消都要先确认** | `requestClose()` 返回 false 且 `pendingDiscard='close'`；确认后才真正关闭 / 退回查看并重灌表单 |
| 无脏数据直接放行                | 避免「每次关抽屉都弹确认」的过度防御                                                           |
| **域校验具名结果**              | year 1200 → `invalid-year`、runtime 99999 → `invalid-runtime`，都不弹二次确认                  |
| 保存成功                        | `expectedVersion=7`（读侧版本）、退出编辑、回报 `before=7/updated=8`                           |
| 电视才带 seasons                | tv 条目载荷含数组、movie 条目不含该键                                                          |
| **CAS 冲突**                    | `conflict` 呈现服务端现值、**不退出编辑态**、不写错误横幅                                      |
| 「加载最新」                    | 回报 `updated`、退出编辑、`info` toast                                                         |
| 保存失败（非冲突）              | 错误横幅 + `error` toast、编辑态保留                                                           |

**bite**：把 `requestClose()` 里的脏数据判断换成 `if (false)` → 脏数据用例立即红（1 failed / 8 passed），
其余 8 例仍绿，证明该断言真的依赖闸门逻辑。

### D3 刻意不做

- **不**把打标（`toggleMark` / `createAndTag`）一起搬：它有自己的 operation-id 重试语义
  （`create-operation.ts`）与既有单测，混进编辑会话会让状态机职责膨胀。
- **不**把 `mode` 的过渡动画/焦点搬家：见 D1。
- **不**改任何用户可见行为：e2e 43 例（movies / overlays / keyboard / confirmations / api-failures /
  form-validation / async-feedback）+ 全量 web e2e 156 例全部通过；模板只把内联实现换成 desugar。

## 验证

| 项                 | 结果                                                                       |
| ------------------ | -------------------------------------------------------------------------- |
| `MovieDetail.vue`  | **599 → 464 行（−135）**                                                   |
| 新单测             | ✅ **10 passed**（含脏数据闸门、域校验、CAS、seasons 载荷、版本推进回归）  |
| bite（关闸门失效） | ✅ 1 failed / 8 passed                                                     |
| 详情相关 web e2e   | ✅ **43 passed（144.7s）**                                                 |
| 全量               | 见当轮收口（type-check / unit / 18 门禁 / build / web:build / web:e2e）     |

## D4 抽取过程真实踩到的三个坑（都留了守卫）

### 坑 1：`entry` 按值捕获 → 第二次保存必然 409

首版 deps 是 `entry: MediaEntryResponse`（值）。父级在「季/集标记」保存后会用新条目
（`recordVersion+1`）替换 prop，而组合式函数里的 `media = computed(() => deps.entry.media)`
捕获的是 **setup 时的旧对象** → 编辑保存提交旧 `expectedVersion` → 409 → 抽屉停在编辑态、
`.tv-series-summary` 消失（e2e `web-media-kinds` 的「编辑同步」用例）。

修法：deps 改成 `getEntry: () => MediaEntryResponse`（与 `episode-watch` 的 `getEntry` 同形），
并加单测「父级在会话期间推进版本 → expectedVersion 用最新条目」。**bite**：把实现改回按值捕获，
该用例立即红（10 例中 1 failed，其余 9 绿）——因为其它用例的条目从不变化，正好说明「为什么单测会漏」。

### 坑 2：e2e 跑的是**构建产物**，revert 源码后不重建会得到假结论

排查时把 `MovieDetail.vue` 恢复到 HEAD 后直接跑 `npx playwright test`，同一用例仍然红——差点得出
「与本次重构无关、是既存缺陷」的错误结论。实际 `apps/web` 的 e2e 用 `vite preview` 消费 `dist/`：
**不 `npm run web:build` 就是在跑上一次的旧产物**。重建后同一用例立刻变绿，问题随即定位到坑 1。

**纪律**：判定「是不是我改坏的」，必须先 `web:build` 再跑；`npm run web:e2e` 自带 build，单跑 spec 不带。

### 坑 3：`attachBeforeUnload` 在「部分 window 桩」上抛 TypeError

单测（无真 DOM）里 `useUnsavedGuard` 变脏会 `attachBeforeUnload(globalThis.window)`；worker 复用让
别的 spec 留下的 `window` 桩残留时，`addEventListener` 不存在 → `TypeError` 打穿 `watch(immediate)`。
症状是全量单测红、单跑绿。

修法：按能力检测（`typeof target.addEventListener !== 'function'` 直接跳过）；本 spec 另用
`defineGlobal('window', …)` 装最小 Window（由 `isolation:check` 登记还原）。

## 风险与剩余

1. `form` 以 `reactive` 从组合式函数返回并在模板里 `v-model`：类型上是 `MovieEditForm`，但对象身份跨重渲染稳定
   （`reactive` 在 setup 期创建一次），与抽出前一致。
2. `getEntry()` 每次读取当前 prop（坑 1 的修法）；调用方必须传**取值函数**而不是值，否则 409 会以
   「保存后抽屉不动」的形式出现——单测 `父级在会话期间推进版本` 专门钉住这一点。
3. `MoviesView.vue`（592）与 `GalleryView.vue`（598）仍贴门禁；`GalleryView` 是 dev-only 组件画廊，
   优先级低于业务组件，留待后续轮次。
