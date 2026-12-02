# ADR-060: 删除扩展 SPA 的 shadcn 动画层（CSS 产物 −3,489 B / −4.0%）

- **日期**: 2026-12-01
- **状态**: Accepted（SPA CSS 产物 88,135 B → **84,646 B**；`ds:check` 立零基线棘轮）
- **前置**: ADR-054（SPA 流式字号清零，同一「先证明零引用、再删、再立守卫」的套路）、ADR-035（web-ui 单入口）
- **范围**: `apps/extension/src/libraries/styles/style.css`、`apps/extension/scripts/check-design-tokens.cjs`（§5 新守卫 + 自检 14→17 例）

## 背景

上一轮把「死 CSS」的扫描器写出来之后，先量了两个大文件：`apps/web/src/movies/movies.css`（1586 行）
与 web-ui/web 的字面量 `box-shadow`——**两者都是 0 命中**（前几轮的守卫确实在起作用）。
但把同一把尺子挪到扩展 SPA 的 `style.css`（569 行）就露了：

| 残留                 | 内容                                                                                                                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shadcn 动画工具类    | `.animate-in` / `.animate-out` / `.fade-in-0` / `.fade-out-0` / `.fade-in-80` / `.fade-out-80` / `.zoom-in-95` / `.zoom-out-95` / `.slide-in-from-{top,bottom,left,right}-2`                                                  |
| 动画主题变量与关键帧 | `--animate-{accordion-down,accordion-up,fade-in,slide-up,scale-in,in,out}` 7 个 + `@keyframes {accordion-down,accordion-up,fade-in,slide-up,scale-in}` + `@keyframes {umm-enter,umm-exit}` 与 `--tw-enter-*/--tw-exit-*` 机械 |
| 旧文字层级类         | `.text-primary-content` / `.text-secondary-content` / `.text-tertiary-content`                                                                                                                                                |
| 旧品牌渐变类         | `.bg-brand-gradient`（注释称给 `Button variant="gradient"` 用，但 web-ui 的 `UiButton` 并不使用）                                                                                                                             |

合计 **16 条工具类 + 7 个主题变量 + 7 个 keyframes**，逐条核实为**全仓零引用**（`class="…"` 命中 0；
`.vue/.ts` 里也没有动态拼接）。

## 决策

### D1 整块删除（不是保留待用）

SPA 早在 ADR-033/035 迁到 `Ui*` 原语 + `text-ui-*` 角色类，动效由原语内部的
`<Transition>` + `--ui-dur-*` / `--ui-ease-*` 完成。这套 shadcn 工具类**没有任何未来用途**：
需要动效就写 `<Transition>`，需要品牌渐变就用 `UiButton variant="primary"`（`--ui-brand` 家族）。

删除后在原位留 ADR 注释，说明「删了什么、替代写法、守卫在哪」。

### D2 `ds:check` 增「SPA 禁 shadcn 动画工具类」零基线棘轮

`checkSpaLegacyAnimationUtilities`：扫 `src/libraries/styles/*.css`（先剥离注释），命中即以 ADR-060 报错：

| 模式                                                                                                              | 替代                               |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `.animate-in` / `.animate-out` / `.fade-in-*` / `.fade-out-*` / `.zoom-in-*` / `.zoom-out-*` / `.slide-in-from-*` | Vue `<Transition>` + `--ui-dur-*`  |
| `--animate-{in,out,fade-in,slide-up,scale-in,accordion-*}` 主题变量                                               | 同上（`@theme` 里不再放动画）      |
| `@keyframes umm-enter` / `umm-exit`                                                                               | 同上                               |
| `.text-{primary,secondary,tertiary}-content`                                                                      | `text-ui-ink` / `-soft` / `-muted` |
| `.bg-brand-gradient`                                                                                              | `UiButton variant="primary"`       |

自检 14 → **17 例**（Transition/令牌写法通过、`.animate-in` 红、旧三级文字色红）。

### D3 认真做「零引用」举证（这次差点被注释反咬两口）

1. 第一版守卫把 `style.css` 判红——因为**我自己的 ADR 注释**里写了 `` `.fade-in-*/…` ``，
   其中的 `*/` **提前闭合了注释**，剩下的文本被当成 CSS 扫描（上一轮在 `arch:check` 里踩过同一个坑）。
2. 修注释后 `npm run build` 报 `@theme blocks must only contain custom properties or @keyframes`——
   同一块注释里还有 `.fade-in-*/.zoom-*`，同样含 `*/`，把 `@theme` 块撑坏。

结论：**在注释里引用通配选择器时，不能写出字面 `*/`**；改用 `…` 或空格分隔。

## 验证

| 项                                       | 结果                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 引用举证                                 | 16 个类名全仓 `class` 命中 0；7 个 `--animate-*`、7 个 keyframes、`--tw-enter/exit-*` 外部引用 0                       |
| `style.css` 源体积                       | 21,518 B / 618 行 → **19,569 B / 463 行（−1,949 B / −155 行）**                                                        |
| **SPA CSS 产物**（`webui-bridge-*.css`） | 88,135 B → **84,646 B（−3,489 B / −4.0%）**（HEAD 版与新版各构建一次对比）                                             |
| `ds:check --self-test` / 实树            | ✅ 17 例 / ✅ 新增行 `SPA motion: no shadcn animation utilities (11 rules scanned)`                                    |
| bite                                     | ✅ 把 `.animate-in { animation-name: umm-enter; }` 加回 → `banned by ADR-060 → shadcn 动画工具类（改用 <Transition>）` |
| `build`                                  | ✅ exit 0（修复注释 `*/` 后）                                                                                          |
| SPA e2e（popup/options 6 个 spec）       | ✅ **25 passed（66.3s）**                                                                                              |
| 全量                                     | 见当轮收口（type-check / unit / 18 门禁 / gates:self-test / build）                                                    |

## 风险与剩余

1. `@theme` 里现在没有任何动画变量：若将来要用 Tailwind 的 `animate-*` 工具类，需要在 `@theme` 重新声明
   并**同时**放开守卫（那是一次显式决策，不是顺手加）。
2. `webui-bridge.css` 仍有 84.6 KB（Tailwind + web-ui 主题 + 旧 shadcn 语义桥）。真正的大头是桥接层本身：
   它仍被 `style.css` 的 38 处 `var(--background/--card/…)` 消费。要再瘦身就得把那 38 处迁到 `--ui-*`，
   属于视觉回归风险更高的下一波。
3. 这轮再次验证「扫描器好写、零引用举证难」：注释里的 `*/`、`@theme` 的语法限制都能让「看起来干净」
   的删除变成构建失败——所以每次删 CSS 都必须跑 `build`，不能只看 `ds:check`。
