# ADR-063: 浮层阴影令牌化（4 个语义令牌，删 17 条 dark 覆盖）+ 字面量基线棘轮

- **日期**: 2026-12-01
- **状态**: Accepted（`design-tokens.css` 新增 4 个 `--umm-shadow-*`；删 17 条 `:host(.umm-theme--dark)` 覆盖规则；基线上线）
- **前置**: ADR-034（iOS 语义分层）、ADR-061（颜色语法统一）、ADR-026（棘轮风格）
- **范围**: `apps/extension/src/scenario/douban/styles/*.css`（19 个文件）、`apps/extension/scripts/check-design-tokens.cjs`（新守卫 + 自检 19→21 例）、`apps/extension/scripts/overlay-shadow-baseline.json`（新）

## 背景

上一轮做完整数体与颜色语法后，同一把尺子量到**阴影**：

| 事实                                                                          | 数字                    |
| ----------------------------------------------------------------------------- | ----------------------- |
| 注入浮层里的 `box-shadow` 字面量                                              | **95 处 / 56 种不同值** |
| 其中「同几何、light/dark 一对」的重复                                         | 4 组，覆盖 **37 处**    |
| 每处 dark 变体都要单独写 `:host(.umm-theme--dark) .x:hover { box-shadow: … }` | **17 条规则**           |

典型形态（`photos.css` / `celebrities.css` 完全一样）：

```css
.umm-photo-card:hover {
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.1);
}
:host(.umm-theme--dark) .umm-photo-card:hover {
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
}
```

同一个视觉语义在 19 个页面里各写一遍、并且各自维护深色值——**没有任何单一事实源**，
调一次「卡片悬停强度」要改 10+ 个文件。

## 决策

### D1 收成 4 个语义令牌，深色值在 token 层翻转

| 令牌                      | light                  | dark        | 原占用 |
| ------------------------- | ---------------------- | ----------- | ------ |
| `--umm-shadow-card`       | `0 4px 16px black/8%`  | `black/25%` | 9      |
| `--umm-shadow-card-hover` | `0 4px 16px black/10%` | `black/30%` | 6+5    |
| `--umm-shadow-tile`       | `0 2px 8px black/6%`   | `black/20%` | 4      |
| `--umm-shadow-tile-hover` | `0 2px 8px black/8%`   | `black/25%` | 4+2    |

- **颜色由 Tier-1 静态令牌派生**（`color-mix(in srgb, var(--umm-static-neutral-1000) N%, transparent)`），
  不是原始 `rgb()`——`ds:check` 对 `design-tokens.css` 的「零 rgb 字面量」约束照旧成立
  （第一版写了 `rgb(0 0 0 / 0.08)` 立刻被守卫打回）；
- 页面样式只写 `box-shadow: var(--umm-shadow-card-hover)`；**17 条 dark 覆盖规则整条删除**
  （它们本来只含一条 `box-shadow`）；
- 计算值完全等价：`color-mix(#000 8%, transparent)` 就是 `rgba(0,0,0,0.08)`。

### D2 剩余一次性阴影走「基线棘轮」

仍有 51 处一次性阴影（徽章光环、播放器描边等），本轮不强行归语义。新增
`scripts/overlay-shadow-baseline.json`（`literalShadows: 51`），`ds:check` 统计**颜色字面量个数**：

- 逐 `rgb()` / `#hex` 计数，而不是「逐声明」——`box-shadow: var(--x), 0 4px rgb(...)` 这种**混写也要计入**
  （第一版按声明计数，bite 时用混写直接绕过，属于守卫漏洞，已修）；
- 超过基线即失败，并在消息里给出「用 `--umm-shadow-*` 或 `color-mix`」的写法与下调方式。

### D3 刻意不做

- **不**把 51 处一次性阴影也硬套进 4 个令牌：它们多为徽章光环/播放器描边，语义不同，
  硬套会改变观感（本轮原则仍是「零视觉变化」）。
- **不**改任何几何/alpha 值：令牌内容 = 原字面量，属于纯 dedupe。
- **不**把 dark 覆盖规则改成 `color-mix` 再保留：既然令牌层已翻转，保留覆盖就是双写。

## 验证

| 项                | 结果                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| light 侧替换      | **20 处**（19 文件）→ `var(--umm-shadow-*)`                                                                |
| dark 覆盖规则删除 | **17 条**（只剩一条 `box-shadow` 的规则整条删除）                                                          |
| 字面量阴影        | 95 → **51**（下降 44，宏基线 51）                                                                          |
| `ds:check`        | ✅ 新增行 `overlay shadows: 51 literals (baseline 51, tokenised rest)`；自检 19→**21 例**                  |
| bite              | ✅ 混写 `var(...) + 0 4px rgb(...)`（+1 处）→ `字面量 52 处，超过基线 51` 点名失败                         |
| 计算值探针        | ✅ `x133` / `x134`（读 `getComputedStyle` 的颜色与阴影）+ `x44/x65/x94/x105/x100` → **16 passed（33.2s）** |
| `build`           | ✅ exit 0                                                                                                  |
| 全量              | 见当轮收口（type-check / unit / 18 门禁 / gates:self-test / build）                                        |

## 风险与剩余

1. 阴影令牌目前只服务浮层（`scenario/douban/styles`）；legacy 注入层与 sehuatang 仍是字面量，
   范围未纳入本轮基线——若将来要统一，应扩基线扫描目录并同步下调。
2. 深色阴影强度仍是「经验值」（25/30/20/25%）；令牌化后现在**只在一处**，将来做对比度/亮度实测时
   调整成本从「19 个文件」降到「4 行」。
3. 混写计数是按 `rgb()`/`#hex` 出现次数，理论上 `oklch()`/`hsl()` 字面量不会被计入；仓库已由
   `ds:check` 的 hsl 禁令覆盖，且 ADR-061 后 rgb 已是唯一写法。
