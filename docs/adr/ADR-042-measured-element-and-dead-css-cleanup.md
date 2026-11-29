# ADR-042: web-ui 测量 composable 收口与 legacy 注入层死负载清理

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「响应式 composables」+「性能优化」；输入 = 2026-11-25 只读 composable/legacy 审计）
- **前置**: ADR-037（legacy 注入层并入 iOS，确认 `.umm-status--*` 权威样式在豆瓣 Shadow DOM）、ADR-039（composable 2-消费方提取规则）
- **范围**: `packages/web-ui/src/composables/use-measured-element.ts`（新）+ Tabs/SegmentedControl/Table 三个原语；`entrypoints/content/styles/{global,badge-styles}.ts`（死负载删除）

## 背景（实测）

1. **测量脚手架三处重复**：`UiTabs` / `UiSegmentedControl` / `UiTable` 各自手写「挂载首测 + ResizeObserver +
   fonts.ready 复测 + 依赖 watch 复测 + 卸载清理」；坐标语义不同（Tabs 用 rect 偏移、Segmented 扣容器边框、
   Table 量滚动溢出），但生命周期逐行同构。任何一处漏 `disconnect()`/`removeEventListener` 都会让
   `ui-cleanup.mjs` 的监听器泄漏守卫变红——重复第 4 份时几乎必然发生。
2. **`REVIEWS_BADGE_STYLES` 是死负载**：60 行 `.umm-status` / `.umm-status--{done,none,wish,doing}` 被拼进
   **每个注入页** 的 `ALL_STYLES`，但全仓 light-DOM 零消费方——这些类只出现在豆瓣 Shadow DOM
   （权威样式在 `scenario/douban/styles/base.css`，其 wish/none 语义由 `ds:check` 反向守卫钉住），
   而 Shadow DOM 不继承 document 级注入样式。等于每页多带 1.4 KB 永不命中的 CSS，且形成「双源」，
   未来有人改一处忘另一处即静默漂移。

## 决策

### D1 `useMeasuredElement`（3 个真实消费方）

`packages/web-ui/src/composables/use-measured-element.ts`：

```ts
useMeasuredElement(
  target: () => HTMLElement | null,
  measure: () => void,
  options?: { watchSources?: () => unknown; afterFonts?: boolean; windowResize?: boolean },
): void
```

拥有：挂载首测、`ResizeObserver(target)` 回调、`document.fonts.ready` 复测（默认开）、
`window resize` 监听（默认关，Table 开）、`watchSources` 变化后 nextTick 复测、卸载清理。
**几何计算仍留在各原语**（坐标语义不同，不抽象化）；消费方改动仅为删除脚手架 + 一行调用。
行为等价：Tabs/Segmented 保持「首测→RO→fonts→watch」，Table 保持「首测→RO→window resize→watch」且不做 fonts。

### D2 删除 `REVIEWS_BADGE_STYLES` 死负载

- 删除 `badge-styles.ts` 的整块定义；`global.ts` 同步删除 import、`ALL_STYLES` 插值、
  `GlobalStyleBlock` 联合成员、`ALL_GLOBAL_STYLE_BLOCKS` 顺序项、`GLOBAL_STYLE_BLOCK_SOURCES` 映射；
- 按需子集 API 的块数 **12 → 11**（`global-styles-subset.spec` 标记表同步）；
- 证据：`composeGlobalStyles` 的调用方只有 `injectGlobalStyles()` / URL 子集，全仓无 `'reviews-badge'`
  显式引用；light DOM 无 `.umm-status--*` 生产者（grep 全仓命中均为豆瓣 Shadow DOM 或测试 fixture）；
- 收益：**content.js 注入 CSS 减少 1,439 B（219,750 → 218,311 B）**，每个注入页都省。

### D3 守卫与咬合

- 新 spec `tests/unit/web/web-ui-measured-element.spec.ts`（6 例）：挂载首测 + observe + 卸载 disconnect；
  RO 回调复测；windowResize 开/关与卸载移除；watchSources 复测；afterFonts 开/关；目标为 null 不抛错。
  bite：删 `observer?.disconnect()` → teardown 用例红，还原 → 6 绿。
- 几何正确性由既有 `web:probes`（21 探针 / 1045 断言，Tabs/Segmented/Table 的指示器/滑块/滚动几何）
  与 `web:e2e`（键盘、选中态、焦点）继续兜住——本波未动任何 CSS/几何。
- 死负载删除由 `global-styles-subset.spec`（11 块标记 + 顺序 + 严格小于全量）与构建产物体积体现。

## 影响与验证

| 项 | 结果 |
| --- | --- |
| `npm run type-check`（6 workspace） | ✅ exit 0 |
| 定向单测（measured-element / global-styles-subset / global-styles-tokens） | ✅ 21 passed |
| bite 实证（删 disconnect） | ✅ 1 红 → 还原 6 绿 |
| `web:probes`（Tabs/Segmented/Table 几何 + 清理守卫） | ✅ **21/21、1045 断言、0 重试（210s）** |
| `web:e2e`（表格/页签/分段交互、键盘、a11y） | ✅ **148 passed（6.9m）** |
| `test:unit` 全量 / 13 项静态门禁 / `build` | ✅ **3655 passed / 0 failed** / ALL PASS / exit 0 |
| content.js 体积 | **219,750 → 218,311 B（−1,439 B）** |
| README / 公开出口 | `useMeasuredElement` 加入 `index.ts` 与 README 行为基元段；组件原语计数仍 31（探针 meta 不受影响） |

## 风险与剩余

1. 抽象边界：只抽象「触发时机」不抽象「几何」——若未来出现第 4 个测量消费者且坐标语义仍不同，继续复用；
   若语义同构（同一种 rect 计算），再考虑上层 helper。
2. `useMeasuredElement` 导出属公共 API 增量（README 已登记）；若将来移除，需按冻结路径协议处理。
3. 死负载删除后，若有人把豆瓣 `.umm-status--*` 类错误地用于 light DOM，将不再有样式兜底——
   这正是期望行为（样式只应来自其权威位置）；新增 light-DOM 状态视图应走 `.umm-status-chip` /
   `.umm-list-status` / `UiBadge`。
