# ADR-070: 「抽屉内组件禁用视口断点」守卫（把 ADR-068 的教训变成门禁）

- **日期**: 2026-12-01
- **状态**: Accepted（`ds:check` 新增 `checkDrawerScopedMediaQueries`；自检 25→27 例；当前 0 违规 / 6 个 max-width 块）
- **前置**: ADR-068（抽屉容器查询：发现的真实 bug）、ADR-054（iOS 密度阶梯是**视口**语义）、ADR-026（门禁体系）
- **范围**: `apps/extension/scripts/check-design-tokens.cjs`

## 背景

ADR-068 修掉了一个具体 bug：`.mv-season-row` 只在抽屉里渲染，却用 `@media (max-width:480px)`
切紧凑布局 —— 抽屉宽度与视口无关（560px 上限、内容盒≈512px），1440px 桌面下那条断点永不命中，
6 列固定轨道把「编辑集/移除」压成 50px，并被 axe 判 `target-size(serious)`。

修完只剩一条口头规则（「组件用 `@container`，页面用 `@media`」）。**口头规则会重犯**——
这正是本仓库一贯用棘轮/守卫解决的那类问题。

## 决策

### D1 规则只针对「抽屉内部组件」，用一份显式前缀清单表达

```js
const DRAWER_SCOPED_CLASS_PREFIXES = ['mv-season-', 'mv-episode-', 'tv-series-'];
```

`ds:check` 逐块解析 `apps/web/src/**/*.css` 里的 `@media (…max-width…)`，若块内出现这些前缀，
就报错并给出正确写法（`@container mv-drawer (max-width: …)`）。

**为什么用清单而不是「自动判断谁在抽屉里」**：判断「某个类是否只在抽屉渲染」需要解析模板与组件树，
既慢又脆；而清单本身就是契约——新增抽屉内组件时把前缀加进去，是**一处显式决定**而不是隐式猜测。

### D2 刻意不把 `.mv-drawer` 自身写进清单

第一版把 `mv-drawer` 也列进去，守卫立刻在 `movies.css` 报了两处（`max-width:720px` / `480px` 块）。
读代码后确认那是**误报**：抽屉在 ≤720px 视口会变成全宽（`width: 100vw` + 更小内边距），
这是**容器自身的尺寸**——容器查询无法查询自己，只能按视口。

因此清单只收「抽屉内部的组件」（它们的可用宽度由抽屉决定），并在注释里写明这条边界。
误报被修掉之后，守卫的 0 违规才有意义：它现在拦的是真问题，不是把噪声压到基线里。

### D3 自检 + bite 双证

`--self-test` 新增两例：`@container` 放行、`@media` 里写 `.mv-season-*` 必红（25 → **27 例**）。
真实 bite：把季行断点改回 `@media (max-width:480px)` → 守卫点名
`apps/web/src/movies/movies.css: @media (max-width: 480px) 里出现抽屉内组件选择器 .mv-season-*`。

## 验证

| 项 | 结果 |
| --- | --- |
| 当前状态 | ✅ `drawer-scoped breakpoints: 0 viewport @media in 6 max-width blocks` |
| 自检 | ✅ 25 → **27 例**（放行 + 拦截） |
| bite | ✅ 改回 `@media` → 点名 `.mv-season-*` 并给出 `@container mv-drawer` 写法 |
| 误报处置 | ✅ `.mv-drawer` 自身（≤720px 全宽）从清单移除，并在注释里写明「容器查询不能查询自己」 |
| 全量 | 见当轮收口（type-check / unit / 18 门禁 / build / gates:self-test） |

## 风险与剩余

1. 清单需要人工维护：新增「只在抽屉/浮层里渲染」的组件时忘记加前缀，守卫就管不到它。
   缓解：ADR-068 与本文都把它写进流程；代码里前缀旁有逐条理由注释。
2. 规则只覆盖 `max-width`／`width <=` 形式的视口断点；`@media (orientation: …)` 等其它维度未纳入。
3. 同类风险还存在于**其它容器**（例如未来的分栏面板、ECharts 卡片）；届时应把清单升级为
   「容器上下文 → 禁用前缀」的映射表，而不是继续加名字。
