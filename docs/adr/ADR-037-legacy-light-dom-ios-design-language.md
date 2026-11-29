# ADR-037: legacy light-DOM 注入层并入 iOS / web-ui 设计语言

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「并入 iOS/web-ui 设计语言」；承接 ADR-033/034/036 的同语言收口路线的最后一块皮肤面）
- **前置**: ADR-018（三层令牌）、ADR-019（M3 角色）、ADR-020（on-color 配对）、ADR-021（Vibrancy 暗色）、**ADR-033（iOS 语言 = 目标）**、ADR-034（豆瓣浮层迁移模板）、ADR-035（SPA 单入口无前缀）、**ADR-036（色花堂浮层四阶段）**
- **范围**: `apps/extension/src/entrypoints/content/styles/*`（tokens/global/badge/component）、`entrypoints/content/ui/*`（doulist 模态、check-viewed 面板）、`entrypoints/content/handlers/sehuatang-menu.ts`、`libraries/styles/toast-css.ts`、`libraries/styles/tokens.static.css`（一枚 dead token 清理）
- **不改**: 令牌名与消费面（只改值）、Shadow DOM 架构、宿主页面元素（ADR-026 D7）

## 背景

ADR-033 §6 的统一路线表里，legacy 注入层（light DOM，注入到 IMDb/NeoDB/Bangumi/TMDB/PT/Mukaku/JavDB/Bilibili/YouTube 等宿主页）是最后一块**仍停 pre-iOS 调色板**的皮肤面。2026-11-25 只读审计（本 ADR 的输入）实测出三个**可量化缺陷**，不是「看起来旧」：

1. primary indigo `#4f6ef7` 配白字仅 **4.28:1 < AA 4.5**（`tokens.ts` 旧值；`.umm-btn--primary` / NeoDB 默认按钮 / 色花堂共享 `--umm-fill-primary`）；
2. doulist 模态 muted `#5d6a81` 在 `#fff` 上 **4.17:1**、在 `#fafafa` 上 **3.99:1**（13px 表格/占位/标签文字）；
3. 色花堂 ☰ 菜单样式表在 handler 层，**逃过了 ADR-036 P1 的 fluid-字号清零**（`font-size: clamp(...)`、32px 控件、8px 圆角），同一浮层出现两种刻度。

## 决策

### D1 目标语言 = ADR-033 iOS；令牌名冻结，只改值（同 ADR-034 D2 / ADR-036 D2）

light-DOM 注入层无法加载 `@umm/web-ui/theme.css`（不可在宿主页建 `:root` 级 Tailwind），故沿用 ADR-018 的 L3 架构：`tokens.ts` 持 Tier-3 值副本，`global.ts` 的 `THEME_VARS/DARK` 拼成 `--umm-*` 语义表。**所有令牌名、CSS 变量名、消费选择器不变**，改的是值；未注入表的旧站点由 `var(..., fallback)` 保底（fallback 同步 iOS 值）。

### D2 primary = iOS systemBlue solid pair（白墨）

| 令牌 | 旧值 | 新值 | 依据 |
| --- | --- | --- | --- |
| `COLOR_PRIMARY_START` | `#4f6ef7`（白 4.28 ✗） | `#0066cc`（白 **5.57**） | static `ios-brand-fill` |
| `COLOR_PRIMARY_END` | `#3a55ec` | `#0057ad`（白 **7.08**） | static `ios-brand-strong`（= web-ui `--ui-brand-solid-hover`，同步该 static 值消除双源漂移） |
| `COLOR_PRIMARY_START_DARK` | `#3e63dd` | `#0a6fdb`（白 **4.87**） | static `ios-brand-fill-dark` |
| `--umm-fill-primary` | indigo 渐变 | `linear-gradient(180deg,#0066cc,#0057ad)`；dark 平铺 `#0a6fdb` | iOS 实底档；渐变形状保留（既有渐变断言不破） |

文字/图标/焦点环仍由 `--umm-accent` 承担（light `#0062cc` 白底 5.80 / dark `#4a9eff` vibrancy-0 6.18）——**`--umm-fill-primary` 不得在白字下借 `--umm-accent`**（dark 下白字只有 3.65）。

### D3 状态**文字**档 = iOS st-*/danger；**填充**族不动

| 令牌 | 旧值 | 新值 |
| --- | --- | --- |
| `COLOR_STATUS_TEXT_DONE` / `_DARK` | `#047857` / `#6ee7b7` | `#1b7a3d`（白 5.39 / page 4.83）/ `#4cd07d`（vib 8.61） |
| `COLOR_STATUS_TEXT_NONE` / `_DARK` | `#b91c1c` / `#fca5a5` | `#c7001c`（白 6.10 / page 5.46）/ `#ff6961`（vib 6.03） |

填充族（none=红渐变 / wish=紫 / doing=蓝 / done=绿，白墨）是 C1 四轮矩阵 + ADR-036 P2 的**锁定语义**（`ds:check` 反向守卫），本 ADR 不动。`#c7001c` 仍是红，不改 none 语义。

### D4 doulist 模态 → iOS role map（修复 AA 缺陷）

`createDialogTheme(dark)` 的 41 个 role 全部重映射（`doulist-theme.ts` 为纯数据、无 DOM，新增单测钉值）：

| 角色 | light 旧 → 新 | dark 旧 → 新 |
| --- | --- | --- |
| 面板底 / 内嵌控制底 | `#fff`（保留）/ `#f5f5f5→#f2f2f7` | `#1c1c1e`（保留）/ `#161618→#28282b` |
| 表头/行 hover | `#fafafa→#f0f0f5` / `#f5f5f5→#f0f0f5` | `#2c2c2e→#28282b`（outlined 表头；`muted` 在其上 4.51） |
| 文字三级 | `#1a1a1a/#333/#5d6a81` → `#1c1c1e/#48484a/#636366` | `#f4f4f5/#c9c9cb/#98989d` → `#ffffff/#c7c7cc/#8e8e93` |
| 品牌文字 / 实底 | `#3a55ec` → `#0062cc` / `yesBtnBg #0066cc` | `#7e9bf9` → `#4a9eff` / `yesBtnBg #0a6fdb` |
| onAccent（实底墨色） | 白（保留） | `#10141b → #ffffff`（**修复**：深墨在 `#0a6fdb` 上仅 ~3.6） |
| 控制边界 | `#d0d0d0` → `#8a8a8e`（3.44:1） | white 14% → `#7c7c80`（4.09:1） |
| 选中底 / 已看绿 | `#f0f4ff→#e9f2ff` / `#0f7a43→#1b7a3d` | `rgba(10,132,255,.12)→rgba(74,158,255,.14)` / `#6fcf73→#4cd07d` |

几何/排版同步 iOS 刻度（`doulist-dialog.ts`）：面板圆角 `14→16`、按钮/关闭圆角 `8→10`（微件保留 4/8）、
字号 `17→16`、`13.5→13`、`14.5→14`、`11.5→12`、断点字号 `12/13/14/15→12/13/14/14`；
过渡 `.12s/.15s → 120ms/180ms`。焦点可见性由 `global.ts` 的 `[class*="umm-"]:focus-visible` 兜底。

### D5 legacy toast（全站注入）→ iOS 反馈实底 + iOS 动效

| 变体 | 旧 | 新（白墨实测） |
| --- | --- | --- |
| success | `rgba(17,111,70,.96)→rgba(11,83,53,.98)` | `#1b7a3d → #0f5c2c`（5.39 / 8.3） |
| error | `rgba(164,43,60,.96)→rgba(126,28,48,.98)` | `#c7001c → #8a0014`（6.10 / 9.6） |
| info | indigo `#3a55ec→#2f43cf` | `#0066cc → #0057ad`（5.57 / 7.08） |
| loading | `#2563eb→#1d4ed8` | `#0a6fdb → #0060c7`（4.87 / 6.00） |

入场/离场 `350ms cubic-bezier(0.4,0,0.2,1)` → **`240ms cubic-bezier(0.25,0.1,0.25,1)`**（iOS standard；
`prefers-reduced-motion` 收敛块保留）；进度条同步 240ms。

### D6 色花堂 ☰ 菜单（handler 层样式表）补齐 ADR-036 P1 漏网

标题/菜单项 fluid `clamp()` → 固定 **16px / 14px**；关闭按钮 `32px / 圆角 8` → **30px（control-sm）/ 圆角 10**；
菜单项 `min-height:36px`（与同一浮层的按钮同高政策一致）。DOM/交互/焦点陷阱不变。

### D7 守卫（防复发，全部 bite 实证）

- `ds:check`：`SPOT_CHECKS` primary 改指 `ios-brand-fill/strong(+dark)`；状态文字档改指 `ios-st-done/ios-danger(+dark)`；
  新增 **legacy primary=systemBlue 语义守卫**（回退 indigo 即红）与 **toast iOS 调色板守卫**（旧 indigo/blue 回退即红）；
  新增 9 对对比度断言（**71 → 80 对**）：primary 实底白字 ×3、状态文字档 ×6。
- 新增 `tests/unit/doulist-theme-ios.spec.ts`（4 例）：浅/深 role map 钉值、pre-iOS 色值泄漏禁令、实际承载面对比度 ≥4.5（纯 hex 计算）。
- `global-styles-tokens.spec.ts` 钉值同步（primary/状态文字/控件边界 fallback）。
- 附带清理：删除从未定义过的 `--umm-overlay-border-strong` 间接层（3 处 var 链统一走
  `THEME_VARS` 已有的 `--umm-border-strong`，消除「静默 fallback 漂移」路径）；删除
  `tokens.static.css` 三枚 wish 暗色 amber dead token（零消费方）。
- bite 实证：① `COLOR_PRIMARY_START` 改回 `#4f6ef7` → ds:check 3 条红（statics/语义/固定值守卫）；
  ② `createDialogTheme` accent 改回 indigo → doulist spec 3 红；还原后分别全绿。

### D8 刻意不动（登记，勿「顺手统一」）

1. **暗色 Vibrancy 表面与文字档**（原 `#1f2531/#262d3b`、`#a9b4c6/#8b98ad`）：**已由 ADR-044 收口**——
   legacy 注入层改 iOS Grouped 中性档（`#28282b/#3a3a3c`、`#c7c7cc/#8e8e93`）；色花堂浮层以
   `uslVarsForHost()` 的 compat 覆盖保留 ADR-036 P2 的四个 Vibrancy 值（不改已 Accepted 的记录）。
2. **NeoDB 平台品牌四色**（amber/green/indigo/violet dark）：平台品牌例外，AA 已有守卫。
3. **状态填充渐变族**：C1/ADR-036 锁定（none=红、wish=紫），本 ADR 只改文字档。
4. **Bilibili/YouTube 浮层与列表徽章的站点仿色**：贴合宿主 chrome 是设计意图；仅其「状态色板」可在后续波次并入 iOS 状态色（视频浮层几何 14/9px 圆角、10px 字号亦留后续）。
5. **`tokens.static.css` 旧 amber wish 三枚 dead token**：ADR-036 wish 改紫后已零消费方，本波删除（防琥珀回退被误引用），非行为改动。

## 影响与验证

文件清单见「范围」；`--umm-*` 名与选择器零改动，回滚 = 还原 `tokens.ts`/`tokens.static.css`/`doulist-theme.ts`/`doulist-dialog.ts`/`toast-css.ts`/`sehuatang-menu.ts` 对应值。

| 验证项 | 结果 |
| --- | --- |
| `npm run ds:check` | ✅ 80 对对比度全绿；primary/toast 语义守卫绿；`--umm-*` 明暗对称 45 对绿 |
| `npm run type-check` | ✅ 5 workspace exit 0 |
| 定向单测（global-styles-tokens / doulist-theme-ios / doulist-dialog-render / sehuatang-styles / sehuatang-controls / motion-discipline / umm-status-badge / x26g） | ✅ 96 passed（含新增 4 例） |
| bite 双证 | ✅ 见 D7 |
| `npm run build` + 扩展 e2e 冒烟（imdb / bangumi / sehuatang / javdb / bilibili） | ✅ build exit 0；e2e **9 passed**（imdb×3、bangumi 渐变证明、sehuatang×3、x68 dim、bilibili 千卡 chunked） |
| 全量 `test:unit` | ✅ **3639 passed / 0 failed**（含新增 doulist-theme-ios 4 例；同轮另修 2 个既有红：format wrapper 与 restore-cli 排序） |
| **新 e2e 浏览器探针**（`imdb-detail-roundtrip`：「legacy injected styles resolve the ADR-037 iOS roles」） | ✅ 4 passed（真实 Chromium 量浅/深 computed：`--umm-accent`、主按钮实底渐变/平铺、面板表面、done 文字档、dark secondary）；bite 实证（primary 改回 indigo → 1 红，还原 → 绿） |

## 风险与剩余工作

1. 注入层视觉为可感知换肤（primary indigo→systemBlue、toast 四变体底色、doulist 模态整面）；用户目标明确要求统一，且回滚面已列。
2. **浏览器渲染证据**：2026-11-25 轮 2 已补 e2e computed-style 探针（真实 Chromium 浅/深两套角色），
   仍缺的是 headed 截图的人工视觉验收（自动化不断言「好不好看」，只断言值/对比度）。
3. 剩余：视频浮层（bilibili/youtube）几何/状态色板、列表徽章仿色、`REVIEWS_BADGE_STYLES` 在 `ALL_STYLES` 中的重复 payload（与豆瓣 `base.css` 双源，已确认 src 内零 `.umm-status--` 消费方，删除需同步 `global-styles-subset` 的工具子集登记）。
