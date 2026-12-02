# ADR-078: 同值重复声明守卫扩面（全部 CSS）+ 再清 22 处

- **日期**: 2026-12-01
- **状态**: Accepted（22 处同值重复清零；守卫范围 `style.css` → **全部 54 个 CSS**，扫 1158 条声明）
- **前置**: ADR-077（同值重复守卫首次落地，范围仅 `style.css`）
- **范围**: `apps/extension/src/scenario/douban/styles/*.css`（11 文件）、`packages/web-ui/src/theme.css`、`apps/extension/tests/unit/web/web-ui-tokens.spec.ts`、`apps/extension/scripts/check-design-tokens.cjs`

## 背景

ADR-077 把「同值重复声明」清零并加了守卫，但范围只有 `style.css`。
按同一把尺子扫全部 54 个 CSS 文件，仍有 **22 处**，全部是同一个模式：

```css
:host                 { --umm-bg: var(--umm-color-surface); }   /* 亮色 */
:host(.umm-theme--dark) { --umm-bg: var(--umm-color-surface); } /* 又写一遍，值完全相同 */
```

涉及 `theme.css`(8) / `design-tokens.css`(3) / `detail.css`(2) 与 8 个页面样式各 1 处，
外加 `packages/web-ui/src/theme.css` 的 `--ui-brand-solid-ink`。

这些重复同样**不改变计算值**（`:host` 在深色下依旧匹配，值又相同），
代价是「改一处忘另一处」——尤其 `--umm-bg` 这类基础令牌，改错一半会让深色主题出现亮色块。

## 决策

### D1 删除深色块里的同值声明（21 处）

规则只用一条：**若深色块（`:host(.umm-theme--dark)` / `.dark` / `[data-theme=dark]`）里的声明
与文件前部（非深色块）的同名声明值完全相同 → 删除深色侧那一行**。

安全性来自 CSS 级联本身：亮色选择器在深色下依然匹配，值又相同，删掉深色侧不影响任何计算值。

### D2 `--ui-brand-solid-ink` 归位到亮色 `:root`

`theme.css` 里它是「白墨压品牌实底」，两套主题同值；删除深色侧后，
`web-ui-tokens.spec` 的对称性检查会要求它要么有深色覆盖、要么登记进 `THEME_INVARIANT`。
按语义登记：**白墨对品牌实底是主题无关的**（与既有的 `--umm-ink-on-fill` 同类）。
同时把该声明从深色块移回亮色块，并在注释里写明「两套主题同值」。

### D3 守卫范围扩到全部 CSS（3 个根）

```js
const DUP_TOKEN_DIRS = [src, ../../packages/web-ui/src, ../../apps/web/src];
```

当前：`custom properties: 0 same-value duplicates (1158 declarations in 3 roots)`。

## 踩到的坑：注释里的选择器字符串把脚本骗了

清理 `--ui-brand-solid-ink` 时，我用「文件里第一处 `:root[data-theme='dark']` 之后」作为深色区起点；
但**文件头注释里就写着 `:root[data-theme='dark']`**（第 5 行的设计说明），于是「深色区」从注释开始，
脚本删掉的是**亮色**那条声明，深色那条反而留着。

`web-ui-tokens.spec` 立刻报出两条相反的错误（「dark 块里的孤儿令牌」+「已在 dark 定义，应从 THEME_INVARIANT 删除」），
把方向指了回来。

**教训**：解析器要匹配「选择器行」（`^:root[data-theme='dark'] {`），而不是「包含该字符串的行」。
本轮随后用 `line.trim() === ":root[data-theme='dark'] {"` 修正，并保留注释里的原文（注释有价值）。

## 验证

| 项 | 结果 |
| --- | --- |
| 全 CSS 同值重复 | 22 → **0**（54 文件 / 1158 声明） |
| `ds:check` | ✅ `custom properties: 0 same-value duplicates (1158 declarations in 3 roots)` |
| bite | 在 `:host(.umm-theme--dark)` 里加回 `--umm-bg` → 点名「声明了 2 次且值相同」 |
| 自检 | 31 例（不变） |
| `web-ui-tokens.spec` | ✅ 5 passed（对称性 + 死令牌 + `--mv-*` 别名） |
| `test:unit` / 18 门禁 / `gates:self-test` / `build` / `web:build` | ✅ 3743 / 全绿 / 10 对 / 0 / 0 |
| 浮层 e2e（island / detail / overlay-a11y / status-responsive / sehuatang） | ✅ **10 passed（20.1s）** |

## 风险与剩余

1. 规则判据是「同值」；若某处**确实**需要在深色块写同值来表达「这里刻意不改」，
   应当改成注释说明而不是重复声明——守卫会强制这个选择。
2. 覆盖不到 `.vue` 的 `<style>` 块（当前这批 CSS 都在 `.css` 文件里；将来若出现，扩面时注意）。
3. `theme.css` 里现有 **两个** `:root[data-theme='dark']` 块（L293 / L540）。本轮没合并它们——
   合并属于结构重构，应先确认两块职责是否真的可以合一（一块是颜色阶梯，一块可能是材质/阴影），
   否则容易引入级联差异。
