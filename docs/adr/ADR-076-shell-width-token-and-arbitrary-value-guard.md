# ADR-076: 壳宽令牌化 + 「Tailwind 任意值禁止裸像素/色值」守卫

- **日期**: 2026-12-01
- **状态**: Accepted（新增 `--ui-shell-max` 四档；13 处裸任意值清零；`ds:check` 新规则 + 自检 27→**29 例**）
- **前置**: ADR-054（iOS 密度阶梯：1920/2560/3200）、ADR-035（去 `umm:` 前缀）、ADR-026（门禁体系）
- **范围**: `packages/web-ui/src/theme.css`、`apps/extension/src/entrypoints/{options/App.vue,options/tabs/LinkedTab.vue,options/tabs/RatingTab.vue,popup/pages/DashboardPage.vue}`、`apps/web/src/ui-gallery/GalleryView.vue`、`apps/extension/scripts/check-design-tokens.cjs`、`apps/extension/tests/unit/web/web-ui-tokens.spec.ts`

## 背景

注入层（Shadow DOM）与 SPA 的**颜色/阴影/时长/缓动**在 ADR-061/063/064/065 已全部令牌化；
但还有一个口子：**Tailwind 的任意值** `-[…]` 可以绕过整套设计系统。

实测（249 个 `.vue/.ts`、16 处任意值）：

| 形态 | 处数 | 问题 |
| --- | --- | --- |
| `max-w-[1920px] 6xl:max-w-[2240px] 7xl:max-w-[2560px] 8xl:max-w-[2880px]` | **8**（main + footer 各 4） | 「应用壳宽度」这一件事写了 8 遍；四个值与密度阶梯（1920/2560/3200）一一对应，却没有令牌 |
| `min-h-[60px]` / `min-h-[40px]` | 2 | 等价于标准间距刻度 `min-h-15` / `min-h-10` |
| `rounded-[8px]` | 1 | **绕开了圆角刻度**（10 / 12 / 16 / pill），是真实的风格漂移 |
| `max-w-[320px]` | 1 | 等价于 `max-w-80` |
| `var(--…)` 形式的任意值 | 3 | 合法（令牌在里面） |

## 决策

### D1 新增 `--ui-shell-max`（四档，与密度阶梯同源）

```css
:root { --ui-shell-max: 1920px; }
@media (min-width: 1920px) { :root { --ui-shell-max: 2240px; } }
@media (min-width: 2560px) { :root { --ui-shell-max: 2560px; } }
@media (min-width: 3200px) { :root { --ui-shell-max: 2880px; } }
```

模板侧从 8 处断点变体收敛为 `max-w-[var(--ui-shell-max)]`（main 与 footer 各一处）。
**壳宽的单一事实源从此在令牌层**，改「超宽屏留多少边」只需改 4 行。

### D2 其余裸值按语义归位

| 原值 | 改为 | 理由 |
| --- | --- | --- |
| `min-h-[60px]` | `min-h-15` | 15 × 0.25rem = 3.75rem = 60px（Tailwind v4 间距刻度） |
| `min-h-[40px]` | `min-h-10` | 10 × 0.25rem = 2.5rem = 40px |
| `max-w-[320px]` | `max-w-80` | 80 × 0.25rem = 20rem = 320px |
| `rounded-[8px]` | `rounded-control` | **唯一一处观感变化**：8px → 10px，与系统控件圆角对齐（popup 品牌方块，28×28） |
| `grid-cols-[auto_1fr]` | 保留 | 纯布局模板，不含长度/色值 |

### D3 守卫：任意值里禁止裸长度与色值

`ds:check` 新增 `checkSpaArbitraryValues`：

- 扫 `apps/web/src`（CSS + `.vue`）与扩展 SPA（`entrypoints` + `libraries`）的 `.vue/.ts`；
- 任意值 `xxx-[…]` 若含 **px/rem/em 长度**或 **hex/rgb()/hsl() 色值**，且**不含 `var(--`** → 失败，
  并给出三条正路：`var(--…)` / 标准刻度（`min-h-15`）/ 令牌工具类（`rounded-control`）；
- 当前扫描：**5 处任意值，0 处裸值**。

自检 27 → **29 例**（放行令牌/刻度/布局模板；三处裸值全抓）。

### D4 连带修好两个「看不见」的守卫

新令牌把两条既有守卫的盲区照出来了：

1. `web-ui-tokens.spec` 的「light 每令牌要么有 dark 覆盖、要么在主题无关白名单」——壳宽与主题无关，
   登记进 `THEME_INVARIANT`（该白名单是**枚举**，新增项必须显式登记，正是它想要的语义）；
2. 同一 spec 的「死令牌」检查只扫 `web-ui` + `apps/web`，而 `--ui-shell-max` 是 **Options 页**消费的 →
   把扫描范围扩到 `apps/extension/src/{entrypoints,libraries}`。**扩展 SPA 本来就是设计系统的消费方**，
   这条盲区不修，任何「只被扩展 SPA 消费」的令牌都会被误判为死令牌。

## 验证

| 项 | 结果 |
| --- | --- |
| 裸任意值 | 13 → **0**（`SPA arbitrary values: 0 raw length/color (5 arbitrary values scanned)`） |
| 自检 | 27 → **29 例** |
| bite | 把 options 壳宽改回 `max-w-[1920px]` → 两处（main/footer）点名报错 |
| 单元测试 | ✅ 3743 passed（含 `web-ui-tokens` 5 例、`template-consistency`） |
| 扩展 e2e（popup + options + 响应式） | ✅ **17 passed（35.1s）**（`rounded-[8px] → rounded-control` 的 2px 变化未破坏任何断言） |
| 18 门禁 / `gates:self-test` / `build` / `web:build` | ✅ 全绿 |

## 风险与剩余

1. **`rounded-[8px] → rounded-control`（8→10px）是本轮唯一观感变化**，属刻意的系统对齐；
   popup 品牌方块 28×28 上 2px 差异不可见级，且 e2e 覆盖了 popup 渲染。
2. 守卫只覆盖 `.vue/.ts` 里的 class 字符串；若将来有人把任意值写进 `.md` 示例或运行时拼接的字符串，抓不到。
3. `--ui-shell-max` 目前只被 Options 页消费；若 Web 页面也要对齐壳宽，应直接复用同一令牌（不要再加 `--mv-*` 别名）。
