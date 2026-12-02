# ADR-081: Web 管理界面的壳宽令牌化（记录视图 + 电影视图两条阶梯）

- **日期**: 2026-12-01
- **状态**: Accepted（`--shell-max` 4 档 + `--mv-shell-max` 4 档；Web e2e 新增 `web-shell-density.spec.ts` 2 用例；**计算值零变化**）
- **前置**: ADR-046 D1（密度阶梯）、ADR-076（Options 壳宽令牌 `--ui-shell-max`）、ADR-080（X136 运行时证明）
- **范围**: `apps/web/src/styles.css`、`apps/web/src/movies/movies.css`、`apps/web/tests/e2e/web-shell-density.spec.ts`、`packages/web-ui/QUALITY.md`、`AGENTS.md`

## 背景：同一件事在两个视图里各写一套

Web 管理界面有两条宽度阶梯，都在 `@media (min-width: 1920/2560/3200px)` 里**逐个选择器写死**：

| 视图 | 基线 | 1920 | 2560 | 3200 | 写法 |
| --- | --- | --- | --- | --- | --- |
| 记录（`.shell`） | 1100 | 1240 | 1400 | 1560 | `.shell { max-width: … }` × 4 |
| 电影（`.mv-*` 容器） | 1600 | 1840 | 2080 | 2320 | 7 个选择器共用一块 × 4 |

后果：

1. **同一个「壳宽」有 4 份事实源**，改一次要动 4 处（记录）或 4 块 × 7 选择器（电影）；
2. 电影视图的宽度约束**不在 `.shell` 上**——`movies.css` 把 `.shell.shell--wide` 改成 `max-width: none`（全铺），
   真正约束在 `.mv-*` 容器；因此 `styles.css` 里给 `.shell--wide` 写的那三档**从来没生效过**；
3. 没有任何测试读这两条阶梯的计算值（ADR-080 只覆盖了 Options 页）。

## 决策

### D1 记录视图：`--shell-max` 四档

```css
:root { --shell-max: 1100px; }
@media (min-width: 1920px) { :root { --shell-max: 1240px; } }
@media (min-width: 2560px) { :root { --shell-max: 1400px; } }
@media (min-width: 3200px) { :root { --shell-max: 1560px; } }
```

`.shell { max-width: var(--shell-max) }`；三档里逐选择器的 `max-width` 全部删除。

`.shell--wide` 保留原字面量 1480px —— 它被 `movies.css` 的 `max-width: none` 覆盖，**不参与**记录视图阶梯；
不把它改成令牌，是为了不制造一个「看起来在用、实际被覆盖」的假令牌。

### D2 电影视图：`--mv-shell-max` 四档

```css
:root { --mv-shell-max: 1600px; }
/* 1920 档 */ :root { --mv-shell-max: 1840px; }
/* 2560 档 */ :root { --mv-shell-max: 2080px; }
/* 3200 档 */ :root { --mv-shell-max: 2320px; }
```

`.mv-*` 容器 `max-width: var(--mv-shell-max)`；三档里那 3 块「7 个选择器写死 max-width」删除，
只改令牌（与同档已有的 `--mv-gutter` 并列在同一 `:root` 里）。

**值完全不变**：1600/1840/2080/2320 一个没动，只是从 28 处声明收敛成 4 处。

### D3 运行时证据：`web-shell-density.spec.ts`（2 用例）

| 用例 | 断言 |
| --- | --- |
| 记录视图 | 四视口（1400/2000/2700/3300）→ `--shell-max` 与 `.shell:not(.shell--wide)` 的 computed `max-width` 同时命中 1100/1240/1400/1560 |
| 电影视图 | 4K 下 `.shell--wide` 仍是 `none`（刻意全铺），`.mv-*` 容器 computed `max-width` = **2320**、实际宽度 = 2320、无横向溢出 |

记录视图用例必须先点 `[data-view="records"]` —— 默认视图是电影，`shell--wide` 会把 `.shell` 变成全铺；
这个细节本身就是「同一元素承担两种壳语义」的证据。

## 本轮踩坑（记录在案）

我在第一版里**假设** `movies.css` 的 `max-width: 1600px` 是「隐形硬上限」，改成 `max-width: none`，
结果把电影视图的全铺上限也一并去掉了（4K 上海报墙会铺满 3840px）。实际真相是：
那 1600 是**基线值**，三档覆盖在文件末尾（1840/2080/2320）——我最初的 grep 只搜了 `1600`，没搜完整数值集。

排查方式：在浏览器里枚举 `document.styleSheets` 中所有 `wall.matches(selector)` 且带 `max-width` 的规则，
一次就看到 4 条（token + 3 个档位）。**教训：假设「有个错误」之前，先把该属性在该元素上的所有匹配规则列出来。**

## 验证

| 项 | 结果 |
| --- | --- |
| 计算值 | **零变化**（1600/1840/2080/2320 与 1100/1240/1400/1560 原样保留） |
| `web-shell-density.spec.ts` | ✅ **2 passed（4.8s）** |
| bite：记录 4K 档 1560 → 1500 | ✅ `Expected "1560px" / Received "1500px"` |
| bite：电影 4K 档 2320 → 2000 | ✅ `Expected "2320px" / Received "2000px"` |
| web e2e（新 spec + `web-movies`） | ✅ **12 passed（34.4s）** |
| `test:unit` / 18 门禁 / `gates:self-test` / `build` / `web:build` / 探针 | ✅ 3743 / 全绿 / 10 对 / 0 / 0 / 28 探针 1085 断言 `repo-invariants` 5 passed |
| 文档 | QUALITY 矩阵登记 `web-shell-density.spec.ts`；AGENTS web e2e **44 spec / 160 用例** |

## 风险与剩余

1. 记录视图与电影视图**仍然是两条独立的阶梯**（1100 系 vs 1600 系）。它们服务于不同视图（列表 vs 海报墙），
   刻意不复用同一令牌；但两者都在 1920/2560/3200 三档上移，未来若要「一次调所有视图」，
   应引入 `--shell-scale` 之类的比例令牌，而不是再复制一套数值。
2. Popup 的宽度由浏览器决定（约 320–800px），没有阶梯可验；ADR-080 的 X136 + 本 ADR 的 web spec 合起来覆盖了
   三个可调宽度的界面中的两个。
3. spec 里 `[class~="…"]`、`[data-view="…"]` 这类选择器与实现耦合；若 `UiNav` 改 `item-data-key`，
   本 spec 会红——这是有意的（比静默失效好）。
