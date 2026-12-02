# ADR-064: 过渡时长令牌化（316 处 → 4 档 `--umm-dur-*`）+ 字面量基线棘轮

- **日期**: 2026-12-01
- **状态**: Accepted（三层新增 `--umm-dur-{fast,base,slow,slower}`；316 处替换；剩余 70 处走基线）
- **前置**: ADR-063（阴影令牌化，同一「先归类再棘轮」的方法）、ADR-033/034（iOS 语义分层）
- **范围**: `apps/extension/src/**`（46 文件）、`design-tokens.css`、`entrypoints/content/styles/global.ts`、`libraries/styles/style.css`、`check-design-tokens.cjs`（新守卫 + 自检 21→23 例）、`scripts/overlay-duration-baseline.json`（新）

## 背景

颜色与阴影统一之后，同一把尺子量到**动效时长**：

| 事实 | 数字 |
| --- | --- |
| `transition` / `transition-duration` 声明 | **209 条** |
| 其中的时长字面量 | **316 个**（`0.15s` 195、`0.2s` 59、`0.3s` 47、`0.25s` 15） |
| 分布 | **46 个文件**（douban 页面样式、sehuatang TS 模板、legacy 注入样式、SPA） |

四个值占 99%：`0.15s / 0.2s / 0.3s / 0.25s`。它们表达的是同一件事——「微交互时长」——
却没有任何单一事实源：想统一「悬停反馈快一点」要全仓搜索替换，且很容易只改到一半。

## 决策

### D1 四档时长令牌，三个 token 层各定义一次

| 令牌 | 值 | 对应原字面量 |
| --- | --- | --- |
| `--umm-dur-fast` | 150ms | `0.15s`（195 处） |
| `--umm-dur-base` | 200ms | `0.2s`（59 处） |
| `--umm-dur-slow` | 250ms | `0.25s`（15 处） |
| `--umm-dur-slower` | 300ms | `0.3s`（47 处） |

三个层各自有 token 源，**必须都定义**（否则 `var()` 解析失败会让整条 `transition` 失效，
表现为「动效突然消失」而不是报错——这是本轮最危险的坑）：

1. 浮层：`scenario/douban/styles/design-tokens.css` 的 `:host`；
2. legacy 注入层：`entrypoints/content/styles/global.ts` 的 `THEME_VARS`；
3. SPA：`libraries/styles/style.css` 的 `:root`。
   （sehuatang 复用 legacy 的 `THEME_VARS`（`uslVarsForHost()` 把 `html {` 重宿主成 `:host {`），
   因此第 2 条同时覆盖它。）

**时长与主题无关**，所以只在亮色基线定义一次；`ds:check` 的「`--umm-*` light/dark 成对」守卫
为此新增豁免（`THEME_INVARIANT_UMM` 增加 4 个 `--umm-dur-*`，与既有的 `--umm-ink-on-fill` 同类）。

### D2 只替换 `transition*` 里的时长

`animation` / `scroll-behavior` 等属于另一条轴（节奏 ≠ 微交互），本轮不动。
替换后 `transition: color var(--umm-dur-fast)` 与原 `transition: color 0.15s` **数值完全相等**
（150ms = 0.15s），因此没有任何时序变化。

### D3 剩余 70 处一次性时长走基线棘轮

`0.5s`（10）、`0.4s`（9）、`0.38s`（6）、`0.35s`（5）、`180ms`/`120ms`/`240ms`（各 5）… 多为进度条、
骨架屏、抽屉滑入等**专门节奏**，本轮不强行归并。新增
`scripts/overlay-duration-baseline.json`（`literalDurations: 70`）；`ds:check` 逐**时长字面量**计数
（含 `var()` 与字面量混写），超基线即失败。

### D4 刻意不做

- **不**把 `--umm-dur-*` 与 web-ui 的 `--ui-dur-*` 强行对齐：后者是 120/200/300ms 的另一根刻度，
  浮层/注入层无法解析 `--ui-*`；强行改名会改变 150→120ms 的观感。两套刻度并存但各自有单一事实源，
  已在三处注释写明。
- **不**动 `animation` 的时长与 `cubic-bezier` 曲线（曲线是第三条轴，需单独归类）。
- **不**改任何数值：本轮是纯 dedupe + 单一事实源。

## 验证

| 项 | 结果 |
| --- | --- |
| 替换 | **316 处**（46 文件）→ `var(--umm-dur-*)` |
| 残留字面量 | 70（基线 70） |
| 三层 token 定义 | 浮层 `design-tokens.css` / legacy `THEME_VARS` / SPA `style.css` 各 4 行 |
| `ds:check` | ✅ `--umm-* light/dark key symmetry (49 pairs)`、`transition durations: 70 literals (baseline 70)`；自检 21→**23 例** |
| bite | ✅ 加一处 `opacity 0.4s` → `transition 时长字面量 71 处，超过基线 70` 点名失败 |
| 构建 | ✅ `build` exit 0（三层 `var()` 全部可解析） |
| e2e | ✅ 浮层 + SPA + sehuatang **31 passed（64.2s）** |
| 全量 | 见当轮收口（unit / 18 门禁 / gates:self-test） |

## 风险与剩余

1. **`var()` 未定义会让整条 `transition` 失效且不报错**——这是本类改动的最大陷阱。本轮靠
   「三层都定义 + `ds:check` 的 `Tier-2 var() references all resolve` + `build` + e2e」四道兜住；
   将来往新层（例如新站点浮层）搬动效时，必须先在那一层定义 token。
2. 基线只统计 `.css/.vue/.ts` 里的 `transition*`；内联 `style="transition: …"` 与 `animation` 不在范围。
3. 两套时长刻度（`--umm-dur-*` 150/200/250/300 与 `--ui-dur-*` 120/200/300）并存：若产品决定统一，
   应一次性对齐三层的值并同步两处守卫，而不是逐处替换。
