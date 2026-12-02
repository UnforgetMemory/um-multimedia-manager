# ADR-047: 浮层关闭后的焦点兜底（focus floor）——删除行后焦点不得掉到 body

- **日期**: 2026-12-01
- **状态**: Accepted（修复 2026-12-01 复现的确定性焦点缺陷；`web-async-feedback` 单跑必现 → 全绿）
- **前置**: ADR-042（`useMeasuredElement` 只抽象触发时机）、web-ui 浮层体系（`useOverlay` / `Dialog` / `Drawer`）
- **范围**: `packages/web-ui/src/composables/{use-overlay.ts,focus-retry.ts}`、`apps/extension/tests/unit/web/web-focus-retry.spec.ts`、`apps/web/tests/probes/ui-overlay.mjs`

## 背景

`UiDialog` 的焦点归还语义是「关闭时把焦点还给打开前的 `activeElement`；若它已不可用，则回退聚焦下层浮层
面板」。这条语义有两个已被记录的缺陷（X129 / X147），都在 `useOverlay.deactivate()` 里用「按帧重试」修补过。

2026-12-01 出现**第二类**缺陷，与前者不同：

1. 管理标注框里点某行「删除」→ 确认框打开，`previousFocus` = 该行删除按钮；
2. 确认 → 标记删除成功 → 确认框 `open=false` → `deactivate()`：
   此时行按钮**仍在 DOM 中**（删库成功的重渲染还没执行），`prevFocus.isConnected === true`，
   于是走「可用」分支：`prevFocus.focus()` **成功**，`deactivate()` 直接 `return`；
3. 下一帧重渲染移除该行 → 浏览器把 `activeElement` 回退成 `body`；
4. 兜底重试**从未启动**（`prevUsable` 为真就 return），焦点永久停在 `body`——
   模态仍开着，键盘用户失去焦点锚点。

实测证据：`web-async-feedback.spec.ts` 单跑必现（`确认框关闭后焦点回落到管理框` 轮询 5s 仍为 false）；
页内诊断采样 1.2s 全是 `BODY`，overlay 内部日志为
`deactivate stack=1 prevUsable=true prevConnected=true activeAfter=BUTTON`——
即「focus() 当时成功、随后节点消失」。

## 决策

### D1 兜底不再依赖 `prevUsable` 的瞬时判断

`deactivate()` 里**两条分支都启动焦点兜底**：

```js
if (prevUsable) prevFocus.focus?.();
if (overlayStack.length > 0) void nextTick(() => guardFocusFloor());
```

理由：`isConnected` 只能回答「现在」，回答不了「下一帧还在不在」；而「删库成功 → 列表重渲染」正好
是一个下一帧才发生的移除。把判断交给事后复查，比在事件当下猜更可靠。

### D2 `shouldFocus` 语义：本轮不动作 ≠ 提前放弃

`createFocusRetry` 新增 `shouldFocus?: () => boolean`：

- 返回 `false`：**本轮不落焦点，但继续排下一帧**（窗口内焦点可能稍后丢失——正是本缺陷的形态）；
- 返回 `true`：按原逻辑取面板并聚焦；
- 窗口用尽（`maxAttempts`）自然结束，绝不无限轮询。

同时新增 `focusIsLost()`：`activeElement` 为 `null` / `<body>` / `!isConnected` 三者之一即视为丢失。
它既是「该不该动作」的判据，也保证了**焦点正常时绝不抢**——用户刚点的位置不会被兜底拽回面板。

> 首版实现把 `false` 当成「立即 return」，结果第一次检查（下一帧）行按钮还连着 → 直接放弃，
> 缺陷照旧。这不是假设：`web-async-feedback` 在首版上仍红，改为「不动作但继续等」后全绿。

### D3 两条「不要抢」的护栏（都是实测踩出来的）

**① 任何真实焦点移动都取消兜底。** `guardFocusFloor()` 启动时挂一个捕获阶段的
`document.addEventListener('focusin', …)`，一旦有 focusin 就摘监听并 `cancel()`。
焦点「丢了」的特征恰恰是**没有** focusin（节点被移除时浏览器把 activeElement 静默回退成 body）；
应用自己把焦点交给「编辑」按钮这类场景会立刻取消兜底，二者不竞争。

**② 连续 25 帧（≈400ms）无人接手才算真丢。** 单帧丢失是渲染换挡的正常中间态；应用自己的焦点复原
要等 `out-in` 过渡跑完（`MovieDetail.onModeSettled`：120ms 离场 + 120ms 入场 + `nextTick` ≈ 250ms），
而它**只在 `activeElement === body` 时才接管**。兜底若先一步把焦点放上面板，应用会认为「已经有人处理」
而主动让位，最终把用户按在面板上。

| 阈值             | `web-movies-keyboard`（应用自己复原焦点） | `web-async-feedback`（真丢） |
| ---------------- | ----------------------------------------- | ---------------------------- |
| 3 帧 ≈48ms       | ❌ 红（应用被抢，焦点停在面板）           | ✅ 绿                        |
| 15 帧 ≈240ms     | ❌ 红（过渡刚好跑完，仍抢在前面）         | ✅ 绿                        |
| **25 帧 ≈400ms** | ✅ 绿                                     | ✅ 绿                        |

### D4 窗口与代价

| 参数         | 值                                                      | 说明                                                      |
| ------------ | ------------------------------------------------------- | --------------------------------------------------------- |
| 起点         | 连续 25 帧 ≈ 400ms                                      | 让应用自己的过渡后聚焦先到位（见 D3②）                    |
| 总窗口       | 100 帧 ≈ 1.6s（`FOCUS_FLOOR_MS`）                       | 起点之后仍有约 1.2s 复查窗口                              |
| `intervalMs` | 16                                                      | 一帧；焦点正常时每帧只做一次 `isConnected` 读，代价可忽略 |
| 结束条件     | 聚焦成功 / 有人 focusin / 窗口用尽 / `stillActive` 为假 | 组件卸载时 `cancel()` 照旧                                |

### D5 刻意不做

- **不**在应用层（标注管理行删除）单独补焦点转移：那是「哪个按钮接位」的产品决策，且同类场景
  （媒体列表、分页末页删除）会重复出现；浮层层修一次覆盖全部调用方。
- **不**把 `focus()` 换成 `queueMicrotask`/`requestAnimationFrame` 单次延时：只把问题推迟一帧，
  重渲染耗时不确定，仍是竞态。
- **不**用 `MutationObserver` 监视 `body`：为一次焦点兜底引入全局观察者，成本与噪声都不划算。

## 验证

| 项                                                         | 结果                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `web-async-feedback.spec.ts`（修复前）                     | ❌ 单跑必现（`Expected true / Received false`，全量亦红）                      |
| `web-async-feedback` + `web-movies-keyboard`（修复后同跑） | ✅ 13 passed（1.0m）                                                           |
| `web-focus-retry.spec.ts`                                  | ✅ 8 passed（新增 2 例：`false` 继续等待 / 窗口用尽结束）                      |
| bite：把 `shouldFocus=false` 改回「立即 return」           | ✅ 红：`shouldFocus=false：本轮不动作但继续等待` 失败                          |
| bite：恢复后                                               | ✅ 8 passed                                                                    |
| 阈值回归                                                   | ✅ 3 帧红 / 15 帧红 / 25 帧绿（真实 e2e 跑出来的，见 D3 表）                   |
| `ui-overlay` 探针（同轮修）                                | ✅ 抽屉入场是滑入动画，中途量「右缘贴齐」必然差 24px；改为等动画结束再断言几何 |
| `web:probes`                                               | ✅ 22/22                                                                       |
| `web-ui-consumption`（字面色值守卫）                       | ✅ 通过（同轮把 `movies.css` 的 `rgb()` 收成 `--ui-shadow-bar-up`）            |

## 风险与剩余

1. **1.6s 窗口与动效时长耦合**：400ms 起点对应 120ms×2 的 `out-in` 过渡。若将来把过渡拉到 400ms 以上，
   需同步抬高 `FOCUS_FLOOR_FRAMES`（否则又会出现「兜底抢在应用前面」的红）。关系写在常量注释里，
   但没有自动守卫——属「两处代码靠注释对齐」的已知耦合。
2. `focusIsLost()` 把「焦点在 body」一律视为丢失：若调用方**故意**在关闭浮层后把焦点留在 body
   （例如关闭后整页跳转），兜底会在窗口内把它拉回面板。当前仓内没有这种用法；新增用法需先改判据。
3. Shadow DOM 场景未变：`focusIsLost()` 读 `document.activeElement`（host），宿主内部丢失的细分情形
   仍由 `activeElementIn()` 在陷阱逻辑里处理，不在本兜底范围。
4. 探针环境注意：连续多次 `web:build` / `web:e2e` 后若残留 preview 进程占用端口，`web:probes` 的
   自起服务会代理失败（22 个探针里 toast/tooltip 报 `502 Bad Gateway` 的 console 断言）。属环境噪声，
   清端口后重跑即恢复（本轮实测：残留进程 → 20/22，清空后 → 22/22）。
