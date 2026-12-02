# ADR-068: 抽屉内的布局改为容器查询（首个 `@container` 落地 + 季行拥挤实测修复）

- **日期**: 2026-12-01
- **状态**: Accepted（`.mv-drawer` 成为 container；季行断点 `@media` → `@container`；新增 2 条 e2e）
- **前置**: ADR-038（首屏/布局约束）、ADR-054（iOS 密度阶梯，**视口**断点）、ADR-066（活文档守卫）
- **范围**: `apps/web/src/movies/movies.css`、`apps/web/tests/e2e/web-drawer-container.spec.ts`（新）

## 背景

`apps/web` 里 `@media` 共 31 处，其中一类用在**浮层组件**上：`.mv-season-row`（剧集季编辑行，只在抽屉里渲染）
的紧凑布局被写成 `@media (max-width: 480px)`。

问题是抽屉宽度**与视口无关**：`UiDrawer` 面板是 `max-w-[560px]` + 内边距（`p-5 sm:p-6`），
内容盒约 **512px**。因此在 1440px 桌面视口下，这条断点永远不命中，用户看到的是 6 列固定轨道：

```
64px  115px  88px  104px  50px  50px     ← 实测（1440px 视口，512px 容器）
数量   标题   集数   状态   编辑集  移除   ← 两个按钮被压到 50px，3 字标签已挤
```

一句话：**同一个组件，在抽屉里和在页面里被同一把「视口尺子」量**，而它只存在于抽屉里。

## 决策

### D1 抽屉声明为容器

```css
.mv-drawer {
  container-type: inline-size;
  container-name: mv-drawer;
}
```

容器查询比较的是**内容盒**宽度，因此阈值取 540px：抽屉内容盒 512–520px 命中，页面级宽容器（>540）不命中。

### D2 季行断点：`@media` → `@container`

紧凑布局（4 轨 + 按钮独占一行）原样保留，只把触发条件从视口换成容器；
同时补一条 `.mv-season-status { min-width: 0; width: 100% }` —— 它原本的 `min-width: 104px`
是给 6 列布局用的，放进 96px 轨道会**撑出 8px**（实测 `rowOverflow=8`，子元素诊断直接指到它）。

### D3 判据进 e2e：新增 `web-drawer-container.spec.ts`

两条用例，都不依赖实现细节（不读 CSS 变量、不断言具体类名以外的结构）：

1. **1440px 视口**：抽屉内季行必须是 **4 轨**（`getComputedStyle().gridTemplateColumns` 切分计数）、
   行与抽屉都不得横向溢出；断言消息带上「实测轨道 + 子元素宽度诊断」，失败时不用再加日志；
2. **320px 视口**：全宽抽屉下页面与抽屉都不得横向溢出（守住原有的窄屏契约）。

### D3.5 a11y 守卫抓到的真实回归，以及更好的紧凑布局

第一版紧凑布局保留了旧的 `.mv-season-row > button { grid-column: 1 / -1; justify-self: end }`
——两个按钮**各占一整行、右对齐**。全量 web e2e 立刻红：

```
tv-episode-editor → target-size(serious): All touch targets must be 24px large
@ .mv-season-item:nth-child(2) > .mv-season-row > .active\:text-ink…:nth-child(6)
Target has insufficient size because it is partially obscured (smallest space is 50px by 23px)
Target has insufficient space to its closest neighbors. Safe clickable space has a diameter of 22px
```

（`target` 里的 `.active\:text-ink` 是 Tailwind 变体类被转义后的样子 —— 它指的是「移除」按钮。）

修法不是关规则，而是**换更合理的布局**：两个操作按钮并排占满第二行（各两个轨道），
靶面从 50×23 变成约 175×30、间距 8px，既满足 WCAG 2.2 target-size，也更像 iOS 表单的
「两个次级操作并排铺满一行」。

### D4 刻意不做

- **不**把页面级 `@media` 一起改成容器查询：`.mv-hero` / `.mv-toolbar` / `.mv-wall` 是**页面**，
  按视口换行是对的（ADR-054 的密度阶梯也是视口语义）。只有「组件在自己的容器里」才该用 `@container`。
- **不**改 `UiDrawer` 原语本身：容器类型由使用方声明更稳妥（不同的抽屉可能需要不同的容器语义）。
- **不**顺手重排 6 列布局的轨道尺寸：本轮只解决「跟随错误的尺子」，不调整设计意图。

## 验证

| 项                                | 结果                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| **改前**（bite）                  | `1440px 视口下抽屉内季行应为 4 列紧凑布局（实测 64px 115px 88px 104px 50px 50px）` → 红 |
| 改后                              | 4 轨；`rowOverflow=0`、`drawerOverflow=0`；新 spec **2 passed（5.5s）**                 |
| 全量 web e2e                      | 见当轮收口（158 用例，含本 spec 2 条；`web-tv-sync` 的 320px 用例同跑）                 |
| `web:build` / `type-check` / 门禁 | 见当轮收口                                                                              |

## 风险与剩余

1. `container-type: inline-size` 会给抽屉加上 `contain: layout style inline-size`（**不含 paint**），
   抽屉内 `position: sticky` 的吸底操作栏（`.mv-drawer-actions`）理论上不受影响，本轮由全量 web e2e 覆盖；
   若将来出现「粘不住」，先查这里。
2. 目前只有一处 `@container`。判断标准应写进设计指南：**「这段布局属于组件还是页面？」**——
   组件（抽屉/面板/卡片内）用容器查询，页面用视口媒体查询。
3. `.mv-season-row` 的紧凑布局里两个按钮各占一整行（`grid-column: 1 / -1`），行高增加；
   若产品嫌高，应改成「两个按钮共享一行」，而那属于设计决策，不在本轮范围。
