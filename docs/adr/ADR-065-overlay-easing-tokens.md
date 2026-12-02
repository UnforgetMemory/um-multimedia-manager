# ADR-065: 缓动曲线令牌化（3 档 `--umm-ease-*` + 曲线基线棘轮）

- **日期**: 2026-12-01
- **状态**: Accepted（三档缓动令牌；29 处自定义曲线替换；剩余 22 处走基线）
- **前置**: ADR-064（时长令牌化，紧接的同一轴）、ADR-033/034（iOS 语义分层）
- **范围**: `apps/extension/src/**`（13 文件）、`design-tokens.css`、`entrypoints/content/styles/global.ts`、`libraries/styles/style.css`、`check-design-tokens.cjs`（守卫 + 自检 23→25 例）、`scripts/overlay-easing-baseline.json`（新）

## 背景

上一轮收完时长，同一条 `transition` 里的另一半——**缓动曲线**——还是散写的：

| 事实 | 数字 |
| --- | --- |
| `transition` / `animation` 声明 | 245 条 |
| 关键字 `ease` | **284 处**（CSS 默认曲线） |
| 自造 `cubic-bezier` 字面量 | 48 处，**11 种不同曲线** |
| 其中头部 3 条 | `cubic-bezier(0.4, 0, 0.2, 1)` ×14、`cubic-bezier(0.22, 0.61, 0.36, 1)` ×9、`cubic-bezier(0.34, 1.56, 0.64, 1)` ×5 |

同一个「弹出手感」在多个页面各写一遍，且 11 条曲线里有的只差小数（`0.34,1.3` vs `0.34,1.2` vs
`0.34,1.56`）——这是典型的「调不动、也不敢调」。

## 决策

### D1 三档缓动令牌（三层各定义一次）

| 令牌 | 值 | 语义 | 原占用 |
| --- | --- | --- | --- |
| `--umm-ease-standard` | `ease` | 标准（= `cubic-bezier(0.25, 0.1, 0.25, 1)`） | 关键字，不强改 |
| `--umm-ease-emphasized` | `cubic-bezier(0.4, 0, 0.2, 1)` | 强调（Material standard） | 14 |
| `--umm-ease-out-soft` | `cubic-bezier(0.22, 0.61, 0.36, 1)` | 缓出（easeOutQuad） | 9 |
| `--umm-ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | 回弹（overshoot） | 5 |

- 三层：浮层 `design-tokens.css`、legacy `THEME_VARS`（sehuatang 复用）、SPA `style.css`；
- **`ease` 关键字不强制改写成令牌**：它与 `--umm-ease-standard` 完全等价，改 284 处只会增加噪声；
  只有**自定义曲线**必须走令牌（这条取舍写进了守卫的错误文案里）；
- 时长/缓动都与会主题无关，因此 `ds:check` 的 light/dark 成对守卫把它们并入
  `THEME_INVARIANT_UMM` 豁免集（既有先例 `--umm-ink-on-fill`）。

### D2 曲线基线棘轮

`scripts/overlay-easing-baseline.json`（`literalCurves: 22`）：`ds:check` 统计
`transition*` / `animation*` 值里 `cubic-bezier(` 的出现次数，超基线即失败，并提示
「用 `var(--umm-ease-*)` 或直接写 `ease`」。剩下 22 处（`ease-in-out` 派生的手写曲线、播放器专用节奏）
本轮不强行归并。

## 踩到并修掉的坑

**把注释写进模板字符串时不能用反引号**：`global.ts` 的 `THEME_VARS` 本身是 TS 模板字符串，
我在其中插入的注释用了 `` `--umm-ease-standard` `` 形式的反引号，直接**截断了模板字面量**——
`type-check` 报 `TS1005`、`build` 报 rolldown 失败、`lint`/`format` 同时红。
修法是把注释里的反引号去掉（并留一句说明「本文件是模板字符串，注释里不能出现反引号」）。

这也是本轮最有价值的一条纪律：**批量改「含注释的模板字符串文件」后必须立刻 `type-check`**，
否则会在后续门禁里以完全不相干的报错形式出现。

## 验证

| 项 | 结果 |
| --- | --- |
| 曲线替换 | **29 处**（13 文件）→ `var(--umm-ease-*)` |
| 残留自定义曲线 | 22（基线 22） |
| `ds:check` | ✅ `--umm-* light/dark key symmetry (53 pairs)`、`transition easings: 22 literal cubic-bezier (baseline 22)`；自检 23→**25 例** |
| bite | ✅ 加一条 `cubic-bezier(0.11, 0.22, 0.33, 0.44)` → `23 处，超过基线 22` 点名失败 |
| 构建 | ✅ `type-check` 0 / `lint` 0 / `format:check` 0 / `build` exit 0 |
| e2e | ✅ 浮层 + SPA + sehuatang **31 passed（57.5s）** |
| 全量 | 见当轮收口（unit / 18 门禁 / gates:self-test） |

## 风险与剩余

1. **`--umm-ease-*` 与 web-ui 的 `--ui-ease-*` 是两根刻度**（后者 `standard=0.25,0.1,0.25,1`、
   `emphasized=0.2,0.9,0.1,1`、`exit=0.4,0,1,1`）：浮层无法解析 `--ui-*`，强行对齐会改观感。
   两套并存但各自有单一事实源，注释已写明。
2. 剩 22 处自定义曲线中仍有「差 0.1 的小数曲线」（`0.34,1.2` / `0.34,1.3` / `0.34,1.56`），
   它们很可能是同一条回弹曲线的三次手滑，应在做视觉回归时合并到 `--umm-ease-spring`。
3. `animation` 的 `steps()` / `linear` 不在本轮范围（进度条与骨架屏需要专门评估）。
