# ADR-046: 大屏密度档、中间宽度响应式与顶栏品牌字号单一源

- **日期**: 2026-12-01
- **状态**: Accepted（收口 2026-11-30 → 12-01 的「密度/响应式/动效」波次，并把其文档口径变成静态门禁）
- **前置**: ADR-033（iOS 设计语言与角色刻度）、ADR-038（首屏性能）、ADR-045（UiTooltip）
- **范围**: `packages/web-ui/src/theme.css`、`apps/web/src/{styles.css,movies/movies.css}`、`apps/web/tests/e2e/web-ui-{density,motion-app}.spec.ts`、`apps/extension/scripts/check-design-tokens.cjs`、`docs/architecture/ios-design-system.md`

## 背景

ADR-033 把 web 面收编到单一角色刻度（`--ui-font-size-*` / `--ui-control-*`），但刻度只有一套基准值：
1920 以上的机器仍在用 1080p 的字号，海报墙内层宽度停在 1600，抽屉/对话框/筛选面板也按基准宽渲染。
同时 1280×720 / 1366×768 这类矮视口首屏被 Hero 与工具栏的垂直留白吃掉一行海报；721–960 的中间宽度
顶栏换行、记录视图侧栏挤压。

11-30 → 12-01 的波次解决了这些，但两处治理缺口留了下来：

1. **规则只在文档里**：`ios-design-system.md` 写着「所有可见文本必须消费 `--ui-font-size-*`，禁止写死 px」，
   没有任何静态门禁——只有 8 分钟的 `web:e2e` 密度矩阵兜底，而且它只断言自己列出的那几个元素。
2. **字号声明重复**：顶栏品牌在 `styles.css`（`.topbar h1`）与 `movies.css`（`.shell.shell--wide .topbar h1`）
   各写一次，宽壳那条特异性 0,2,1 会压掉 ≤720 的媒体查询覆盖（0,1,1）——手机档品牌实际仍是桌面档 20px。
   同一坑在 `.topbar-health` 上已经踩过一次（`styles.css` 有注释），说明这是会复发的类型问题。

## 决策

### D1 密度档 = 角色集合整体上移，且**档位必须完备**

`theme.css` 末尾三档（`min-width` 1920 / 2560 / 3200）把 11 个缩放角色整体上移一步：

| 角色                      | 基准 | 1080p | 1440p | 4K  |
| ------------------------- | ---- | ----- | ----- | --- |
| `--ui-font-size-display`  | 24   | 28    | 32    | 36  |
| `--ui-font-size-title-lg` | 20   | 24    | 28    | 32  |
| `--ui-font-size-title`    | 16   | 18    | 20    | 24  |
| `--ui-font-size-subtitle` | 15   | 16    | 18    | 20  |
| `--ui-font-size-body`     | 15   | 16    | 18    | 20  |
| `--ui-font-size-body-sm`  | 13   | 14    | 16    | 18  |
| `--ui-font-size-small`    | 12   | 13    | 14    | 16  |
| `--ui-font-size-caption`  | 11   | 12    | 13    | 14  |
| `--ui-font-size-mono`     | 12   | 13    | 14    | 16  |
| `--ui-control-sm`         | 30   | 32    | 34    | 36  |
| `--ui-control-md`         | 36   | 40    | 44    | 48  |

**新守卫（`ds:check` §5）**：解析基准 `:root`（首个 `@media (min-width:)` 之前）的缩放角色集合，
要求每个档位定义**完全同一组**。少一个角色 = 该角色在 1080p 以上静默停止缩放（新增角色漏抄是真实路径）。
反方向（档位里出现基准没有的角色）同样报错，防空档位漂移。

- 缩放集合只含 `--ui-font-size-*` 与 `--ui-control-(sm|md)`：`--ui-control-line` 是**描边颜色**，
  不该在每档重复（颜色档由暗色翻转覆盖）。这条边界是守卫第一版误报后定下的（见「风险」）。
- 自检语料覆盖三象限：角色齐全通过 / 漏抄角色变红 / 整档缺失变红。

### D2 web app 的 `font-size` 只接受角色令牌

**新守卫（`ds:check` §5）**：`apps/web/src/**/*.css` 里每个 `font-size` 声明必须是
`var(--ui-font-size-*)`（或 `inherit`/`unset`/`revert`/`100%`/`1em`）。注释内的字面量不计（先剥注释）。
空语料报错——glob 漂移不允许静默通过。当前基线 **52 声明 / 3 文件 / 0 违规**。

配套的代码收口：

| 位置                                         | 改动                                     | 原因                                                      |
| -------------------------------------------- | ---------------------------------------- | --------------------------------------------------------- |
| `styles.css` ≤720 `.topbar h1`               | `18px` → `var(--ui-font-size-title)`     | 18 不在 iOS 刻度上；字面量还会在大屏档停止缩放            |
| `movies.css` `.shell.shell--wide .topbar h1` | **删除** `font-size`，只留字族/字重/字距 | 字号唯一源回到 `styles.css`；宽壳特异性不再压掉手机档覆盖 |

### D3 记录的既有决定（本轮只补文档与守卫，不改行为）

- **720p 高度档**（宽 ≥1024 且高 ≤820）：Hero 顶留白 32 → 20、海报墙顶 20 → 12，不加字号档；保证
  1280×720 首屏仍有完整一行海报。
- **4K 浮层宽度同步上移**：对话框 sm 448 → 544/608/672、md 672 → 800/896/992；toast 448 → 672；
  筛选面板 672 → 800/880/960；抽屉 560/132 → 640/148 → 720/168 → 800/192（文字变大而容器不变是真缺陷）。
- **中间宽度 721–960 / 1024**：顶栏单行（≤72px）、控件组单行（≤44px）、健康态让位（离线仍由错误横幅兜底）、
  导航内部横向滚动、记录视图 1 列（侧栏转横向库条）、1024 起回到 220px 侧栏 + 表双列；≤720 完整换行 +
  `--shell-pad: 16px`。
- **壳 padding 单一源**：`--shell-pad`（24 → 32，窄屏 16）同时驱动 `.shell` 与 `.topbar` 的负外边距 bleed，
  1080p+ 顶栏不再比内容内缩 8px。
- **抽屉动效**：`appear` 保证父级 `v-if` 挂载时 `open` 已 true 也播入场；关闭由父级等 `afterLeave` 再卸载；
  Vue Transition 只读过渡根元素时长，后代 keyframes 需在根上挂同档 `opacity` 过渡作时长载体。
  底部操作栏为「透明 → 表面」渐变 + `blur/saturate` 磨砂，`backdrop-filter` 写 unprefixed 且在 `@supports` 内。

## 守卫与验证

| 项                                           | 结果                                                                                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ds:check --self-test`（新增 5 例，共 9 例） | ✅ 9/9                                                                                                                                  |
| `ds:check`                                   | ✅ 新增两行：`theme.css density tiers complete (3 tiers × 11 roles)`、`web app typography on role tokens (52 font-size decls, 3 files)` |
| bite ①字面量 `18px` 回填 `styles.css`        | ✅ 红：`font-size 18px must use var(--ui-font-size-*)`                                                                                  |
| bite ②1920 档删 `--ui-font-size-mono`        | ✅ 红：`1920px tier missing --ui-font-size-mono`                                                                                        |
| bite ③`movies.css` 恢复重复 `font-size`      | ✅ 红：`手机档品牌字号 = title 16px` 期望 16 实得 20                                                                                    |
| `web-ui-density`（四档 + 中间宽度 + 手机档） | ✅ 3 passed                                                                                                                             |
| `web-ui-motion-app`                          | ✅ passed（reduce 收敛 + 抽屉 appear/离场/磨砂）                                                                                        |
| `web:build`                                  | ✅ exit 0                                                                                                                               |

新增的 e2e 断言（不增用例数，`web:e2e` 仍 151）：顶栏品牌字号四档阶梯 20/24/28/32；≤720 档品牌降为 16 且
必须仍处于宽壳（证明字号规则竞争的成立条件没有被悄悄改掉）。

## 风险与剩余

1. **守卫的角色分类靠显式白名单式正则**：新增 `--ui-control-*` 若不是尺寸（如未来的 `--ui-control-shadow`），
   会被要求进每档或被判为越界——需要同步改 `DENSITY_ROLE_RE`。第一版正是因为把 `--ui-control-line`
   当尺寸而误报三处，已收窄并写进注释。
2. 密度档以 `documentElement.clientWidth` 为准；135% 缩放的 1920 屏会落进 1440p 档（宽度 ~1422），属预期
   （iOS 也是按可视点宽换档）。
3. 中间宽度只覆盖 721–1024 的关键边界（721/768/900/960/1024）；1010 这类落点由同一组媒体查询保证，
   无逐像素断言。
4. 手机档品牌从 20 降到 16 是可见变化（三语 390px 无溢出/裁切由 `web-ui-locales-layout` 覆盖）；
   若产品侧希望回到 20，删除 ≤720 那条覆盖即可（守卫与 e2e 会同时提示）。
