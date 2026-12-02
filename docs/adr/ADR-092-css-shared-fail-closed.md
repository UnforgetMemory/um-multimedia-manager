# ADR-092: 注入层 CSS 共享块 fail-closed（缺样式不再「能挂但没样式」）

- **日期**: 2026-12-02
- **状态**: Accepted（共享块缺失即 reject → 拆壳 + 重试重新 compose；页级缺失仍降级）
- **前置**: ADR-085（静默降级事故）、ADR-086（CSS 资源化）、ADR-090（umreview 登记 H2/M1）
- **范围**: `apps/extension/src/scenario/douban/css-composer.ts`、`apps/extension/tests/unit/douban-css-composer.spec.ts`

## 问题（ADR-090 H2）

`loadCssChunks` 把缺失的块放进 `missing`，`composeStylesForPageLazy` **只用剩下的块继续拼接**，
`mount-factory` 的 `onMissing` 走 `warnLog`（生产默认关闭）。于是：

- 缺 `base.css` / `design-tokens.css` / `theme.css` 时，overlay **照样挂载**，只是没有样式；
- 用户看到一个无样式的壳，控制台也不会有任何输出；
- `mount-plan` 的拆壳 + 重试只处理 **reject**，而这条路永远不 reject。

这正是 ADR-085 记录过的形态——只是从 `console.warn` 换成了「默认关闭的 `warnLog`」。

## 决策：按「块的角色」区分失败策略

| 块                                                                                                 | 缺失时                    | 理由                                        |
| -------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------- |
| **共享块**（`static-tokens` / `design-tokens` / `theme` / `breakpoints` / `page-layout` / `base`） | **throw**                 | 没有它们就没有可用的视觉语言，必须走失败 UI |
| **页级块**（`detail` / `interest` / `photos` …）                                                   | 继续拼 + `onMissing` 报告 | 少一个页面的附加样式仍可读，降级是合理取舍  |

实现（`composeStylesForPageLazy`）：

```ts
const missingShared = preset.shared.filter((name) => missing.includes(name));
if (missingShared.length > 0) {
  throw new Error(`Overlay CSS shared chunks missing: ${missingShared.join(', ')}`);
}
const missingPage = missing.filter((name) => !preset.shared.includes(name));
if (missingPage.length > 0) options.onMissing?.(missingPage);
```

**重试天然会重新 compose**：`runPageMount` 把 `composeCss()` 放在 `run()` 内部，
重试回调调用 `run()`，因此会重新 `loadCssChunks`——而失败不写缓存，所以下一次是真正的重试。

## 验证

新增 3 例（`douban-css-composer.spec`）：

| 用例       | 断言                                                                              |
| ---------- | --------------------------------------------------------------------------------- |
| 共享块缺失 | `rejects.toThrow(/shared chunks missing: base/)`；且**不**走 `onMissing` 降级路径 |
| 页级块缺失 | 返回其余 CSS（含 `/* base */`）、不出现空段、`onMissing` 收到 `['detail']`        |
| 全部就绪   | 拼接顺序 === `getPageStyleChunks('detail')`，`onMissing` 未被调用                 |

**bite**：把 `throw` 换成注释 → `1 failed`（正是 `rejects.toThrow` 那条）；复原 → **8 passed**。

已有的 `douban-mount-plan.spec` 覆盖下游：`composeCss` reject → `removeShell` + `showFailure`，
重试先 `createShell` 再 `run()`（因此会重新 compose）。

## 验证汇总

| 项                                                              | 结果                     |
| --------------------------------------------------------------- | ------------------------ |
| `douban-css-composer.spec`                                      | ✅ 8 passed（+3）        |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §63（本轮末复跑） |
| 浮层 e2e（x137 / x138 / x27b）                                  | 见审计 §63               |

## 剩余（ADR-090 台账）

- **M1** 焦点窗口 1600 vs 960ms；**M2** 探针只比总数；**M3** Web 过滤 `A→B→A` 竞态；
  **M4** 记录视图卸载丢状态；**M6** `Checkbox` 固定 leading；**M7** `--umm-star-font` 旁路；
- **治理**：`package:patch` 自动 commit/tag。

页级缺口的**生产可见性**仍依赖 `warnLog`（默认关闭）。这不是本轮目标：
共享块已 fail-closed，页级降级属于可接受取舍；若要更强，可把页级缺失接到一次性 toast。
