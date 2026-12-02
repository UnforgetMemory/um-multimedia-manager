# ADR-082: Douban 注入层的页宽阶梯（`--umm-page-scale`）

- **日期**: 2026-12-01
- **状态**: Accepted（19 处页宽字面量 → 1 个 scale 令牌 + 4 个派生宽度；新增 `x137` e2e 1 用例；注入层首次获得运行时密度证据）
- **前置**: ADR-046 D1（密度阶梯）、ADR-054（固定排版刻度）、ADR-080（Options 运行时证明）、ADR-081（Web 壳宽令牌）
- **范围**: `apps/extension/src/scenario/douban/styles/{base,albums,book-*,detail,doulists,game-collect,movie-profile,music-*,personage*,search,trailer,user-*}.css`、`apps/extension/tests/e2e/x137-douban-overlay-density.spec.ts`、`packages/web-ui/QUALITY.md`、`AGENTS.md`

## 背景：档位上了，画布没上

Douban 注入层（`scenario/douban/styles/`，Shadow DOM）有三件事同时存在：

1. **38 处** `@media (min-width: 1920/2560/3200px)` 断点——都在调**网格列数**（如 `celebrities` 4→5→6→7 列）；
2. 各页面容器宽度**自己写死**：`1200px` ×9、`1400px` ×5、`960px` ×2、`1600px` ×3；
3. 容器宽度**不参与**那三档（没有任何一处 tier 块改 `max-width`）。

结果是 4K 屏上：网格从 4 列长到 7 列，**画布仍是 1200px** → 卡片被挤窄，
等于「档位上了，画布没上」。而 SPA（Options 1920→2880 / Web 1100→1560、1600→2320）都已参与阶梯，
注入层是唯一掉队的界面——而它恰恰是用户每天看的那一个。

## 决策

### D1 一个 scale，四种语义宽度

`base.css` 的 `:host`（每个页面的 CSS 组合都经 `css-composer` 的 `BASE_SHARED` 带上 `base`）：

```css
:host {
  --umm-page-scale: 1;
  --umm-page-max-narrow: calc(960px * var(--umm-page-scale));
  --umm-page-max: calc(1200px * var(--umm-page-scale));
  --umm-page-max-wide: calc(1400px * var(--umm-page-scale));
  --umm-page-max-xwide: calc(1600px * var(--umm-page-scale));
}
@media (min-width: 1920px) { :host { --umm-page-scale: 1.13; } }
@media (min-width: 2560px) { :host { --umm-page-scale: 1.27; } }
@media (min-width: 3200px) { :host { --umm-page-scale: 1.4; } }
```

19 处 `max-width: <数>px` 全部改成 `var(--umm-page-max*)`。

**为什么用 scale 而不是四套并列数值**：注入层有 32 个页面类型、宽度家族 4 种；
若按 SPA 那样「每种宽度一套三档」，就是 12 个数值要维护，且新增页面容易漏档。
一个比例因子 + 4 个语义宽度 = 改档只改 3 行。

### D2 档位比例与既有网格列数匹配

| 档 | scale | 1200 基准容器 | 对应网格（`celebrities`） |
| --- | --- | --- | --- |
| <1920 | 1 | 1200 | 4 列 |
| 1920 | 1.13 | 1356 | 5 列 |
| 2560 | 1.27 | 1524 | 6 列 |
| 3200 | 1.40 | 1680 | 7 列 |

列数 +1 的同时画布 +13%，单卡宽度基本持平（这是「加列不挤卡」的比例）。

### D3 运行时证据：`x137`

真扩展 + 真构建产物 + Douban 详情页 fixture，三个视口读**计算值**：

| 视口 | `--umm-page-scale` | `.umm-detail-root` computed `max-width` |
| --- | --- | --- |
| 1440 | 1 | 1200px |
| 2000 | 1.13 | 1356px |
| 3300 | 1.4 | 1680px |

同时断言「实际宽度 ≤ min(容器宽, 视口)」与「无横向溢出」——阶梯不能把页面撑出滚动条。

## 验证

| 项 | 结果 |
| --- | --- |
| `x137` | ✅ **1 passed（2.2s）** |
| bite：3200 档 scale 1.4 → 1.2 | ✅ 失败于 `--umm-page-scale`（Expected 1.4 / Received 1.2） |
| 注入层回归（x27b 电影/游戏、x65 详情链接、x101 locale、x137） | ✅ **20 passed（32.3s）** |
| `test:unit` / 18 门禁 / `gates:self-test` / `web:build` / 探针 | ✅ 3743 / 全绿 / 10 对 / 0 / 28 探针 1085 断言对账 |
| 文档 | QUALITY 矩阵登记 `x137`；AGENTS 扩展 e2e **76 spec / 320 用例** |

## 风险与剩余

1. **这是本轮唯一的观感变化**：≥1920 屏幕上注入层容器变宽（1200→1356→1524→1680）。
   动机来自既有设计意图（网格加列），但**没有设计评审**——如果产品希望注入层保持窄画布阅读，改 1 行 scale 即可回退。
2. 只验了 `detail` 页；其余 31 个页面类型共用同一套令牌（`BASE_SHARED` 保证），
   但「某页自己有 `max-width` 覆盖」这种情况只能靠回顾代码发现（本轮已把 19 处全改完，grep 为 0）。
3. `--umm-page-scale` 是**视口**阶梯（`@media`），不是容器查询——注入层是整页覆盖，视口即容器，符合 ADR-070 的例外口径。
