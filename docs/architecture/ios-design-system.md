# Web 管理界面 · iOS 设计语言规范

> **适用范围**：`apps/web`（本地管理界面）与 `packages/web-ui`（组件库）。
> 扩展端（popup/options、豆瓣/色花堂注入层）仍由 `docs/DESIGN_GUIDE.md` 的三层令牌模型管辖；
> 两端共用同一套 **iOS 角色词汇**，见文末「与扩展端的统一路线」。
>
> **单一事实源**：所有色值/字号/圆角/动效只存在于
> [`packages/web-ui/src/theme.css`](../../packages/web-ui/src/theme.css)。
> 本文只记录**角色语义、派生规则、实测对比度与禁则**——不复制色值清单之外的可执行事实。
>
> 守卫（任一为红即阻断）：
> `apps/extension/tests/unit/web/web-ui-tokens.spec.ts`（对称性 / 死令牌 / 叠层）、
> `apps/extension/tests/unit/web/typography-contract.spec.ts`（字阶与角色类）、
> `apps/web/tests/e2e/web-ui-contrast-app.spec.ts`（对比度）、
> `apps/web/tests/e2e/web-ui-invariants.spec.ts`（几何与环境适配）、
> `apps/web/tests/e2e/web-ui-typography.spec.ts`（逐屏字阶）、
> `apps/web/tests/probes/`（22 个原语探针）。

---

## 1. 设计定位

本界面是**高密度桌面管理工具**，不是 iOS App 的移植。因此采用「iOS 的视觉语言 +
桌面的密度约束」：

| 维度 | 采自 iOS                                                            | 刻意不采                                             |
| ---- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| 色彩 | 系统色家族（systemBlue / Green / Purple / Gray）与 Grouped 表面层级 | 原生 `secondaryLabel` 的 alpha 值（小字只有 ~3.5:1） |
| 字体 | SF Pro 优先（`system-ui` / `-apple-system` 解析），负字距大标题     | iOS 17px 正文字阶（会砍掉约 1/3 每屏信息量）         |
| 几何 | 分组卡片、胶囊选中、连续圆角观感                                    | 44pt 触屏最小点按高度（桌面保留 36/30px）            |
| 材质 | 半透明 chrome + 背景模糊（唯一材质层）                              | 全站毛玻璃（会把表面层级冲淡）                       |
| 动效 | 缓入缓出标准曲线、减速入场、加速离场                                | 弹性 spring（桌面高频操作下过冲显得迟滞）            |

**为什么不是逐字复制 iOS**：iOS 系统色是给「大号 SF 字体 + 触屏」设计的。把
`#007AFF`（白底 4.02:1）或 `#FF3B30`（3.55:1）直接用于 12–14px 正文，会同时违反
WCAG AA 与「色彩正确」这一硬要求。因此本规范把每个色相拆成两档：

- **text 档**：用于文字 / 图标 / 焦点环，必须 ≥4.5:1（小字）；
- **fill 档**：用于实底填充，必须与声明的 on-color ≥4.5:1。

---

## 2. 色彩角色

### 2.1 表面（Grouped）

| 角色       | 令牌                | 语义                                         | 实测                                                |
| ---------- | ------------------- | -------------------------------------------- | --------------------------------------------------- |
| 分组底     | `--ui-page`         | 页面背景（iOS systemGroupedBackground）      | —                                                   |
| 卡片       | `--ui-surface`      | 内容卡片（secondarySystemGroupedBackground） | —                                                   |
| 卡片内次级 | `--ui-surface-2`    | 表头 / hover / 次级块                        | 对卡片 1.136（亮）/ 1.158（暗），落在契约 1.12–1.16 |
| 分隔线     | `--ui-line`         | 列表 / 卡片分隔                              | 非文本，不设对比度门槛                              |
| 强分隔     | `--ui-line-strong`  | 需要被看见的边界                             | 对卡片 3.57 / 对页面 3.20（亮）；3.16（暗）≥3:1     |
| 控件边界   | `--ui-control-line` | input/select/checkbox 可点区域               | 对卡片 3.44 / 对页面 3.08（亮）；4.09（暗）≥3:1     |

### 2.2 文字三级

| 角色                       | 令牌            | 用途                           | 亮色实测                | 暗色实测      |
| -------------------------- | --------------- | ------------------------------ | ----------------------- | ------------- |
| label                      | `--ui-ink`      | 标题 / 数值 / 选中             | 17.01 卡片 · 15.25 页面 | 17.01 · 21.00 |
| secondaryLabel（可访问档） | `--ui-ink-soft` | 字段标签 / 未选中导航 / 行表头 | 9.12 · 8.18             | 10.10 · 12.47 |
| tertiaryLabel（可访问档）  | `--ui-muted`    | 提示 / 占位 / 计数 / 时间      | 5.99 · 5.37             | 5.22 · 6.44   |

**禁则**：正文字段不得用 `muted` 顶替 `ink-soft`；hover 必须提升到 `ink`。

### 2.3 品牌（systemBlue 派生）

| 令牌                     | 用途                 | 约束                                                                         |
| ------------------------ | -------------------- | ---------------------------------------------------------------------------- |
| `--ui-brand`             | 文字 / 图标 / 焦点环 | 亮 `#0062cc`（对白 5.80 / 对页 5.20）；暗 `#4a9eff`（对卡 5.34 / 对页 7.63） |
| `--ui-brand-solid`       | 实底按钮底           | 亮 `#0066cc` + 白 5.57；暗 `#0a6fdb` + 白 4.87                               |
| `--ui-brand-solid-hover` | 实底 hover           | 亮 + 白 7.08；暗 + 白 6.00                                                   |
| `--ui-brand-solid-ink`   | 实底上的墨色         | 恒为白，双主题均 ≥4.5                                                        |
| `--ui-brand-soft`        | 浅色选中底 / 徽标底  | 亮 `#e9f2ff`（brand 文字 5.14）；暗 `#0b2540`                                |

**禁则**：`--ui-brand` 不得作为白字实底（暗色下白字仅 3.65:1）；实底一律走 solid 三件套。

### 2.4 状态与反馈

- 状态四态（`--ui-st-{none,wish,doing,done}`）与反馈三色（success/warn/danger）
  是**两套语义**，不得互相借用。
- 每个反馈色带 `-soft`（底）与 `-ink`（在 soft 上的文字）：实测全部 ≥4.5:1
  （如暗色 danger-ink 对 danger-soft 11.92）。
- 评分星 `--ui-star` 是**图形填充**（亮 4.20 / 暗 12.05，满足 3:1），不得用作小号正文色。

### 2.5 材质（Vibrancy）

| 令牌                   | 用途                                                           |
| ---------------------- | -------------------------------------------------------------- |
| `--ui-material-chrome` | 半透明 chrome 底（`color-mix` 引用 `--ui-page`，自动明暗翻转） |
| `--ui-blur-chrome`     | `saturate(180%) blur(20px)`                                    |

**只有覆盖内容的层**可以用材质（当前：应用顶栏）。普通卡片、表格、抽屉面板保持不透明——
每层都半透明等于没有层级。`prefers-reduced-transparency: reduce` 时 chrome 回退为不透明页面底。

---

## 3. 字体与字阶

- 字体族：`--font-display` 与 `--font-body` 均为 `system-ui / -apple-system / SF Pro /
Segoe UI / PingFang SC` 栈。Apple 平台上即 SF Pro；**不再使用衬线展示字**。
- 字阶（桌面密度刻度）：11 / 12 / 13 / 14 / 16 / 18 / 20 / 24（15/17 仅评分星字形）。
- 字重：仅 400 / 600 / 700。
- 角色类：`text-ui-display`(24/1.2/-0.015em) · `text-ui-title-lg`(20/1.3/-0.01em) ·
  `text-ui-title`(16/1.4) · `text-ui-subtitle`(14/1.5) · `text-ui-body`(14/1.6) ·
  `text-ui-body-sm`(13/1.5) · `text-ui-small`(12/1.4) · `text-ui-caption`(11/1.4/0.02em) ·
  `text-ui-mono`(12/1.5)。
- 行高只取 1.1 / 1.25 / 1.35 / 1.4 / 1.75；字距只取 -0.015em / -0.01em / 0.02em / 0.06em / 0.1em。
- **表单控件必须显式写字号**（否则落回 UA 13.3333px）。
- **大屏密度（1080p / 1440p / 4K，ADR-046 D1）**：`theme.css` 末尾的固定档位（1920 / 2560 / 3200）把 11 个
  缩放角色（9 个 `--ui-font-size-*` + `--ui-control-sm/md`）整体上移一档；**每档必须定义完整的角色集合**
  （漏抄 = 该角色在 1080p 以上静默停止缩放）。守卫：`ds:check`「density tiers complete」+ `web-ui-density`
  四档断言 hero / 卡片标题 / 副标题 / 角标 / 顶栏品牌 / 工具控件高度 / gutter / 墙宽。
- **web 排版令牌化（ADR-046 D2）**：`apps/web` 的 `font-size` 只能写 `var(--ui-font-size-*)`，
  禁止字面量 px（写死值在 1080p 以上停止缩放，实测电影卡片、抽屉、表格都曾如此）。守卫：`ds:check`
  「web app typography on role tokens」（当前基线 52 声明 / 3 文件 / 0 违规）。
- **原语内部同样受约束（ADR-048 D2）**：Vue 模板里的字号是 Tailwind 任意值（`text-[15px]`），
  **不在** CSS 守卫的视野内——`ds:check` 另有一条 SFC 守卫禁止 `text-[<n>px]`，字号必须写
  `text-ui-*` 角色类（基线 52 个 SFC / 0 违规）。几何任意值（`max-w-[560px]`、`h-[2px]`）不在范围内。
- **字号声明唯一源**：同一元素不得在 app 样式与视图样式里各写一次 `font-size`——宽壳（`.shell.shell--wide`）
  特异性 0,2,1 会压掉 `@media (max-width: 720px)` 的覆盖（0,1,1），手机档静默沿用桌面档。顶栏品牌即此坑的
  实例（ADR-046 D2 表），现只在 `styles.css` 声明。

---

## 4. 几何、动效与叠层

| 组       | 值                                                                                                                   | 说明                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 控件高度 | 36 / 30px                                                                                                            | 同一行的按钮/输入/下拉/分段同高                             |
| 圆角     | 10 控件 · 12 浮层 · 16 面板 · 999 胶囊                                                                               | 微型元素允许 2/4/6/8                                        |
| 时长     | 120 / 180 / 240ms                                                                                                    | 离场必须与入场对称                                          |
| 曲线     | standard `cubic-bezier(0.25,0.1,0.25,1)` · emphasized `cubic-bezier(0.2,0.9,0.1,1)` · exit `cubic-bezier(0.4,0,1,1)` | standard = iOS 缓入缓出；emphasized 用于入场，exit 用于离场 |
| 叠层     | sticky 30 < 抽屉 40 < 对话框 50 < 轻提示 60 < 下拉 80 < 跳转 90                                                      | 跨组件只走 `--ui-z-*`                                       |
| 阴影     | 卡片 / 悬停 / 主操作 / 浮层 / 对话 / 抽屉                                                                            | 中性黑双层（紧而深 + 大而浅）                               |

选中语义是**刻意的两套**：导航（位置）用 ink 反转；选择（状态）用 brand。两者共享几何与过渡。

**720p 高度档**（宽 ≥1024 且高 ≤820）：hero / 类型 Tab / 工具栏 / 海报墙顶的内边距收紧，保证
1280×720 / 1366×768 首屏仍有完整一行海报；与宽度档正交，不改字号。**4K 档**抽屉宽度与大海报
（560/132 → 640/148 → 720/168 → 800/192）随字号阶梯同步放大，避免文字变大而容器不变。

**浮层宽度**同档上移：对话框 sm 448 → 544/608/672、md 672 → 800/896/992；toast 448 →
544/608/672；筛选面板 672 → 800/880/960。记录视图壳 padding 与顶栏 bleed 共用 `--shell-pad`
（24 → 32，窄屏 16），1080p+ 顶栏不再比内容内缩 8px。守卫：`web-ui-density` 四档断言
记录视图顶栏左缘/宽度/内边距与壳完全一致。

**中间宽度档（721–960）**：顶栏健康态让位（离线仍由错误横幅兜底），品牌与语言/主题控件保持单行，
导航在自身内部横向滚动；记录视图切单列（220px 侧栏转为横向库条），1024 起才回到 220px + 表双列。
≤720 再走完整手机换行与 16px 壳内边距。守卫：`web-ui-density`「中间宽度」用例断言顶栏单行、
控件单行、健康态显隐与记录表单/双列切换。

**抽屉动效与底部磨砂**：`UiDrawer` 用 `appear` 保证「父级 v-if 挂载时 open 已 true」也播放入场；
关闭时父级先置 `open=false`，等 `afterLeave` 再卸载（否则 v-if 直接跳过退场）。Vue Transition 只读
**过渡根元素**的时长，后代 keyframes 需要在根上挂一条同档 `opacity` 过渡作时长载体，否则入场类
下一帧即被移除、动画被取消。抽屉底部操作栏为透明→表面的渐变 + `blur/saturate` 磨砂，向上再用
`::before` 渐隐 24px；`backdrop-filter` 必须写 unprefixed 且在 `@supports` 内（构建器会合并同值
`-webkit-`，Chrome 不认 prefixed）。守卫：`web-ui-motion-app` 抽屉用例（appear/离场/磨砂 computed）。

---

## 5. 环境适配（不可省略）

| 环境                                   | 行为                                                          | 守卫                             |
| -------------------------------------- | ------------------------------------------------------------- | -------------------------------- |
| `forced-colors: active`                | 选中态与焦点环补 `Highlight` outline；复选框选中底/勾用系统色 | `ui-forced-states`               |
| `prefers-contrast: more`               | `muted` 提深（亮 9.12 / 暗 10.91）、`line-strong` ≥3:1        | `ui-contrast-modes` + invariants |
| `prefers-reduced-motion: reduce`       | 动画/过渡收敛到 0.01ms（保留 transitionend）                  | `ui-motion-prefs`                |
| `prefers-reduced-transparency: reduce` | chrome 回退不透明页面底                                       | 人工确认（不在探针内）           |

---

## 6. 与扩展端的统一路线

当前状态（2026-11-25 更新）：

| 面                                                                                         | 状态                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web` / `packages/web-ui`                                                             | ✅ 本文件的 iOS 角色（单一事实源 `theme.css`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 扩展 popup / options（SPA）                                                                | ✅ 语义别名已指向 `--ui-*`（`style.css`）；首屏预涂色与 `--ui-page` 一致；字体 `var(--umm-static-font-body)`；`data-theme` 驱动明暗翻转。实测：light `#f2f2f7` / primary `#0066cc`；dark `#000000` / `#1c1c1e` / primary `#0a6fdb`                                                                                                                                                                                                                                                                                                                                                                                              |
| 豆瓣 Shadow DOM 浮层                                                                       | ✅ **ADR-034 四阶段完成（P1 2026-11-22 / P2–P4 2026-11-23）**：几何+排版（圆角 8/10/16、固定字号 12–24、web-ui 控件 36px/10px）→ 状态/反馈/金色族并入 iOS 语义层（暗色保留 Vibrancy 表面）→ 组件硬编码收敛（card-radius 固定 10、控件高 30/36、fluid 字号清零）→ ds:check iOS 刻度棘轮（573 声明/44 文件）；**表面/文字/品牌族 + 首帧外壳 + 页级 accent 全部改指 iOS 档（P2 补录，indigo 清零，仅留 NeoDB 品牌色）**，68 处圆角/20 处字号字面量改令牌（P3 补录，fluid 字号清零）。例外：wish/none 徽章填充（用户裁决锁定）、NeoDB 平台品牌色、评分金文字档 light=gold-800（iOS star 亮色不达小字 AA）                           |
| 色花堂注入层                                                                               | ✅ **ADR-036 四阶段完成（2026-11-24，面板裁决：wish 改紫 + 表面对齐 iOS Grouped）**：P1 几何+排版（令牌固定 iOS 刻度 12/14、卡片 10px、控件 30px、fluid 字号清零、令牌迁 `:host` 修 var-unset 缺陷）→ P2 颜色（wish 紫系 violet 渐变 + systemPurple 文字档、暗 violet-700×白墨、表面 iOS Grouped page/surface/surface-2、暗色 Vibrancy 保留、71 对比度对全绿、wish 语义守卫反转为 violet）→ P3 组件硬编码收敛（越档圆角清零、shell focus-visible 兜底）→ P4 守卫（sehuatang-styles.spec 6 断言 bite 双证）。例外：NeoDB 品牌色、暗色 Vibrancy、UI_COMPONENT fallback hex（旧站点兼容）。仍走 `--umm-*`/`--usl-*` 体系与既有守卫 |
| legacy 注入层（light DOM：IMDb/NeoDB/Bangumi/TMDB/PT/Mukaku/JavDB + doulist 模态 + toast） | ✅ **ADR-037 完成（2026-11-25）**：primary 改 systemBlue solid pair（旧 indigo 白字仅 4.28:1，现 5.57/4.87）、状态文字档改 iOS st-*/danger、doulist 模态 41 个 role 重映射（修复 `#5d6a81` 白底 4.17:1 AA 缺陷）+ 圆角/字号进 iOS 刻度、toast 四变体改 iOS 反馈实底 + 240ms 标准曲线、色花堂 ☰ 菜单补齐 ADR-036 P1 漏掉的 fluid 字号/30px 控件。对比度 71→**80 对**，新增 legacy-primary 与 toast 语义守卫。**暗面由 ADR-044 收口为 iOS Grouped**（`#28282b/#3a3a3c`、`#c7c7cc/#8e8e93`）                                                                                                                                      |
| 视频浮层（Bilibili/YouTube）+ 列表徽章                                                     | ✅ **ADR-040 完成（2026-11-25）**：状态色板改 iOS 状态族（none `#69696e` / wish 紫 `#8944ab` / done `#1b7a3d` / doing `#0066cc`，白墨 5.39–6.04）；深色宿主卡徽章/非激活态改用 iOS dark 文字档（4.88–7.09，修复旧 fill 档在深卡上 2.4–3.5:1 的 AA 缺陷）；FAB 圆角 14→12、badge 9→8/10→11px、状态与操作按钮 8→10、过渡进 240/180/120ms + iOS 曲线；列表徽章字体改 `inherit`。例外：`ThemeVars` 站点仿色（宿主 chrome 设计意图）                                                                                                                                                                                                 |

已完成的做法：

1. **词汇对齐**：SPA 的 shadcn 角色（background/foreground/card/popover/primary/secondary/
   muted/accent/destructive/border/input/ring/primary-container/sidebar-*/status）直接引用
   web-ui 令牌；
2. **首屏预涂**：内联 CSS 无法引用外部变量，popup/options 的 `index.html` 保留两份字面量，
   值必须等于 `--ui-page`（light `#f2f2f7` / dark `#000000`）；
3. **字体**：`html, body { font-family: var(--umm-static-font-body) }` 放在 `@layer` 之外
   （层内声明实测输给 Tailwind 默认字体列表）；值放 Tier-1 —— web-ui 的 `--font-*` 属
   `@theme inline`，按工具类使用情况条件发射，引用它会在某次重构后静默消失；
4. **验证**：`ds:check` 的 `checkRefs` 仅对 `style.css` 允许 `--ui-*`（须在 `theme.css` 可解析）；
   `design-tokens.css` 仍只允许 static/local（该 Shadow DOM 不加载 web-ui 主题）；
   扩展 e2e 覆盖 popup/options 的主题、滚动、仪表台与 320px 不溢出。

后续（剩余皮肤面）：legacy 注入层的真浏览器 computed-style 探针（当前由 ds:check 对比度 + 纯函数单测守值）、
`REVIEWS_BADGE_STYLES` 在 `ALL_STYLES` 中的重复 payload（与豆瓣 `base.css` 双源）——登记在 ADR-037/040 风险节。

---

## 7. 变更纪律

1. 新颜色先在本文件登记角色与实测值，再写入 `theme.css`；禁止组件内写死色值。
2. 新增主题无关令牌必须登记 `THEME_INVARIANT`；新增颜色令牌必须有暗色覆盖。
3. 新增令牌必须被 `var()` 或工具类真实消费，否则死令牌守卫报红。
4. 调整对比度相关令牌后，必须重跑 `npm run web:probes` 与 `npm run web:e2e`。
5. 不得为通过测试而放宽阈值（4.5 / 3 / 1.12–1.16 是契约，不是建议）。
