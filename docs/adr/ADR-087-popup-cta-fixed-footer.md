# ADR-087: Popup 主 CTA 固定在底栏（矮内容用户不再被折叠线挡住）

- **日期**: 2026-12-01
- **状态**: Accepted（`x126` popup 用例由**红转绿**，并补两条结构性断言；`min-h-0` 修复 flex 收缩）
- **前置**: ADR-069（popup 真情态）、ADR-076（圆角/壳宽令牌）
- **范围**: `apps/extension/src/entrypoints/popup/pages/DashboardPage.vue`、`apps/extension/tests/e2e/x126-responsive.spec.ts`

## 背景：**全量扩展 e2e 抓到的真回归**

轮 51 的改动只碰豆瓣注入层 CSS 交付，但按仓库纪律仍跑了**全量**拓展 e2e（320 用例 / 17 分钟）：
**319 passed / 1 failed** —— `x126-responsive` 的「popup：600×400 无横向溢出且 CTA 完整可见」：

```
Error: CTA 应完整在视口内
Expected: true / Received: false
```

单跑也复现（不是负载抖动），所以这是**既存真问题**被全量跑出来，而非轮 51 引入。

## 根因（两处）

1. **结构**：popup 画布固定 `600×400`（`popup/index.html` 的 `html, body { width:600px; height:400px }`），
   「管理面板」CTA 原本是滚动区里**最后一个元素** → 内容一多就掉到 400px 折叠线以下；
2. **flex 收缩**：即使把 CTA 移出滚动区，滚动区仍需要 `min-height: 0` ——
   flex 子项默认 `min-height: auto`，不写 `min-h-0` 时它会被内容撑高，把底栏顶出窗口
   （实测 600×320 时 CTA `top=358`）。

## 决策

```html
<div class="flex flex-col h-full">
  <header … />
  <div class="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-1"> …卡片… </div>
  <div class="shrink-0 border-t border-line/60 bg-page/95 px-5 pb-3 pt-2 backdrop-blur-sm">
    <UiButton block variant="primary">…管理面板…</UiButton>
  </div>
</div>
```

- **CTA 移出滚动区**：主出口永远可点（高度不够时滚动的是卡片，不是出口）；
- **滚动区 `min-h-0`**：flex 正确收缩；
- 底栏用 `border-line/60 + bg-page/95 + backdrop-blur-sm`，与 iOS 分组风格一致（不引入新视觉语言）。

## 测试侧的两次自我纠正

| 我的第一版 | 为什么错 | 改成 |
| --- | --- | --- |
| 新增「320×320 极窄高下 CTA 可见」 | popup 宽度由 `index.html` 固定 600px，320 宽是**不存在的窗口** | 删除 |
| 再试「600×320 矮窗口」 | 画布高度也固定 400px，320 高同样不存在 | 删除 |

真正的正确做法：**在真实场景（600×400）里补结构性断言**——

```ts
expect(info.cta!.inView).toBe(true);
expect(info.ctaInsideScroller, 'CTA 不应在滚动区内').toBe(false);
expect(info.scroller?.scrollable, '卡片区应是滚动容器').toBe(true);
```

这三条把「CTA 在视口内」从一个**结果**断言升级成「结构正确」的断言：
即使以后内容变多、变少，只要结构不退化就不会误报。

## 验证

| 项 | 结果 |
| --- | --- |
| `x126`（含新增两条断言） | ✅ **3 passed（20.9s）** |
| popup + options e2e（x126 + popup-options + x130） | ✅ **8 passed（26.0s）** |
| 全量扩展 e2e（轮 51 改动后的回归） | 319 passed / 1 failed → 本轮修复该项 |
| `test:unit` / 18 门禁 / `build` / `bundle:check` | ✅ 3747 / 全绿 / 0 / 基线内 |

## 风险与剩余

1. 底栏常驻会占掉约 44px 的卡片可视高度；对 400px 画布来说这是**必要成本**（出口优先）。
2. `popup/index.html` 把画布写死 `600×400`，因此 popup 的响应式只能沿**内容高度**做文章；
   若将来允许更矮/更高的画布，需要同时更新本 ADR 的断言基线与 `x126` 的视口假设。
3. 全量扩展 e2e 17 分钟不进 CI（CI 只跑 4 条冒烟）——本轮再次证明「改一处、全量跑」的纪律价值：
   这次的红与改动本身无关，但**如果没跑全量，它会一直红到下次有人碰 popup**。
