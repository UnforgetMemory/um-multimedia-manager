# ADR-036: Sehuatang Shadow DOM 浮层并入 iOS / web-ui 设计语言（分阶段）

- **日期**: 2026-11-24
- **编号订正**: 2026-11-24 由原 `ADR-035` 改为 `ADR-036`——同日先落的 `ADR-035-spa-single-tailwind-entry-no-prefix` 已占用 035，本文按创建时间序顺延；决策内容未变，代码/文档注释同步改指 036。
- **状态**: Accepted（依 ADR-033 §6 的后续路线与 ADR-034 模式；颜色语义见 D3 待裁决项）
- **前置**: ADR-018（三层令牌）、ADR-021（macOS Vibrancy 暗色）、ADR-022（间距刻度）、**ADR-033（iOS 设计语言 = 目标语言）**、ADR-034（豆瓣浮层同语言迁移，本 ADR 的模板）
- **范围**: `apps/extension/src/scenario/sehuatang/styles.ts` 的 TS 模板常量（GRID_CSS / CONTROLS_CSS / 后续 EFFECTS/MENU 段）+ `uslVarsForHost()` 桥接方向；**不改** Shadow DOM 架构、不改四编排入口（app/app-home/app-search/app-risk）、不重命名 `--umm-*` 令牌、不触宿主页面元素（ADR-026 D7）

## 背景

ADR-033 §6 登记「色花堂注入层」为 iOS 语言统一的最后一块皮肤面：其 `--usl-*`/`--umm-*` 体系（ADR-018/020/021）与 SPA/web 的 iOS 语言并行。ADR-034 已把豆瓣浮层收口（P1–P4，2026-11-23），验证了「只改值不改名 + 分阶段 + ds:check 刻度棘轮」模式可行。本 ADR 把同一模式应用到 Sehuatang 浮层。

## 决策

### D1 目标语言 = ADR-033 iOS，保留宿主融合策略（同 ADR-034 D1）

- 几何与排版采 iOS：控件 30/36px、圆角 10（控件）/12（浮层）/16（面板）、固定紧凑字号刻度 12/13/14/16/20/24。
- 保留 ADR-021 暗色 Vibrancy 与白 alpha 交互态（第三方页面皮肤的材质策略）。
- 保留 light DOM 外框不受影响。

### D2 令牌名冻结：只改值，不改名（同 ADR-034 D2）

`--umm-font-body/caption`、`--umm-fill-wish` 等语义令牌被 styles.ts 与四个编排入口消费。迁移只调 values 与 clamp→fixed 的换算，回归面收敛为「视觉快照 + 对比度断言 + sehuatang-styles.spec 守卫」。

### D3 颜色语义：待裁决项（面板决策，不在 P1）

| 项 | 现状 | iOS 选项 | 备注 |
|----|------|----------|------|
| wish=amber × 深棕墨 | ADR-020/021 的「第三方皮肤」语义 | 改紫系（与豆瓣徽章 violet 决策同族） | ADR-033 §6 明示「需单独裁决」 |
| 表面阶梯 | M3 tone98 底 + 白卡 | iOS Grouped（page #f2f2f7 / surface #fff / surface-2 #f0f0f5） | 涉及 ADR-021 暗色对应 |

**P1 不动颜色**（同 ADR-034 D6）：色彩迁移必须同轮重算 AA，混在几何波里失去可回滚性。

### D4 分阶段

| 阶段 | 内容 | 影响面 | 验证 |
|------|------|--------|------|
| **P1** | 几何+排版：clamp 字号→固定刻度（--umm-font-body→14px、--umm-font-caption→12px、卡片标题/元信息 clamp→12/14/16）、卡片圆角 12→10px、控件高 28→30px | styles.ts 模板常量 | ds:check、build、sehuatang e2e、浅/深截图 |
| **P2** | 颜色：按 D3 面板裁决执行（wish 语义 + 表面阶梯） | global.ts THEME_VARS / tokens.ts | 对比度矩阵重算、ds:check、截图 |
| **P3** | 组件层硬编码收敛 + 六态 | styles.ts 各件 | 逐页截图 + 键盘态抽查 |
| **P4** | 守卫与文档：sehuatang-styles.spec 补 iOS 刻度断言；ios-design-system.md §6 状态表更新 | 测试 + docs | bite check |

### D5 不做的事

- 不改四编排入口的行为逻辑（app/app-home/app-search/app-risk）。
- 不引入 Tailwind 到 sehuatang（内容脚本无构建产物）。
- 不改宿主页面元素样式（scope:check ADR-026 D7）。
- 不在 P1 动颜色（见 D3）。

## 影响与风险

- **风险 1**：字号从流体 clamp 收到固定刻度后，宽屏观感变小（与 ADR-034 风险 1 同性质，刻意对齐 SPA）。
- **风险 2**：卡片圆角 12→10 后紧卡片观感变化（P3 逐件换令牌时统一）。
- **风险 3**：sehuatang-styles.spec 的 345 行类名断言若钉住字号/圆角值会红（P1 逐条核对）。
- **回滚**：P1 仅 styles.ts 模板常量，单 commit 可整体回退。

## P1 落地记录（2026-11-24）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 字号令牌固定化（`--umm-font-caption` 12px / `--umm-font-body` 14px） | `styles.ts` CONTROLS_CSS | 流体 clamp → 固定 iOS 刻度 |
| **令牌定义迁至 `:host`**（不在 header/floatbar 子树内嵌） | `styles.ts` CONTROLS_CSS | 卡片/搜索/首页段不位于 header 子树，嵌套定义曾让 `var()` 解析为 unset → 字号落回 UA 16px（probe 实测捕获并修复） |
| 卡片圆角 12px → `--umm-radius-md`（10px） | GRID_CSS `.umm-card` | iOS card=control 圆角映射 |
| 控件高 28px → 30px（action/search-input/pg-nav/pg-jump/island-switch） | CONTROLS_CSS | iOS control-sm 档 |
| 全部 clamp 字号收敛固定刻度（16 标题/14 正文/13 辅助/11 元信息/20 磁力/24 域名） | GRID/SEARCH/HOME/RISK/EMPTY_CSS | fluid 字号清零 |
| 守卫跟随 | `tests/unit/sehuatang-styles.spec.ts` | 新增 4 断言：字号 iOS 刻度棘轮、圆角棘轮、令牌必须在 `:host`、控件高 30px 档（图片豁免）；bite check 实证有牙 |

实测（列表页，1280×900）：卡片 r=10px、title f=16px、meta f=12px、action h=30px/f=14px；浅/深截图 `sht-p1-*.png` 视觉验收通过（暗色 vibrancy 保留）。

## P2 落地记录（2026-11-24，面板裁决：wish 改紫 + 表面对齐 iOS Grouped）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| wish 语义改紫系 | `tokens.ts` COLOR_WISH_* | 亮 fill=violet 渐变 600→700（9a5bc0/8944ab）× **白墨**（4.53/6.04；原文字档误接填充导致 1.0:1，已由 ds:check 结构锁拦截）、暗=violet-700 实底×白墨（7.63:1，与豆瓣徽章 C1 一致）；浅色面文字档另走 `--umm-color-status-wish` / web-ui `--ui-st-wish`；border/shadow 随紫系 |
| 表面阶梯 iOS Grouped | `tokens.ts` COLOR_OVERLAY_SURFACE/TEXT/ACCENT | page #f2f2f7 / surface #fff / surface-2 #f0f0f5 / line #d1d1d6 / line-strong #87878c / ink #1c1c1e / ink-soft #48484a / muted #636366 / accent #0062cc（暗 accent #4a9eff）；暗色 Vibrancy 三层保留（D1 保留项） |
| UI_COMPONENT fallback 字面量同步 | `component-styles.ts` `check-viewed-panel.ts` | 8 个 fallback hex 改 iOS 值（#f7f9fc→#f2f2f7 等） |
| 守卫反转 | `check-design-tokens.cjs` | wish=amber 语义守卫→**wish=violet**（amber/blue 回退即红）；实底墨≠填充结构锁（白墨）+ SPOT_CHECKS 映射改 iOS static；新增 **85 对** iOS Grouped + wish 实底/文字对比度对全部通过 |
| 真实表层/无障碍回归 | `sehuatang-list-overlay.spec.ts`、`overlay-probe.ts`、`sehuatang-card-render.spec.ts` | Shadow DOM 真实输出锁定：浅/深磁力钮白墨、渐变/暗纯色填充、`aria-label`/`title`、装饰 SVG；复制/hover 不降低 AA 组合 |
| 交互态对比修复 | `styles.ts` / `component-styles.ts` / `badge-styles.ts` | 磁力复制反馈移除 `opacity`/`brightness` 降对比度路径，改为阴影/位移；主按钮 hover 同样只抬升；状态 chip 辅助文字去除 `opacity:0.92`（实测曾降至 4.11/4.44/4.26） |

实测（列表页浅/深）：hostBg #f2f2f7/#1c1c1e、cardBg #fff/#1f2531、title ink #1c1c1e/#eaeef5、磁力钮 violet 渐变（bgImage `linear-gradient(rgb(154,91,192), rgb(137,68,171))`）/暗 violet-700×白墨；浅色/暗色真实 computed foreground/background 均为白墨实底组合；截图 `sht-p2-*.png` 视觉验收通过。辅助状态文字 opacity 已移除，实测状态芯片文字保持完整墨色。

## P3 落地记录（2026-11-24，组件硬编码收敛 + 六态）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 全 shell 可交互元素 focus-visible 兜底 | `styles.ts` GRID_CSS | `:is(a,button,input,select,textarea,[role='button']):focus-visible` 品牌环；floatbar 子树独立环保留 |
| 越档圆角清零复查 | `styles.ts` | P1 清扫后零越档圆角残留 |
| 守卫跟随 | `tests/unit/sehuatang-styles.spec.ts` | 新增 2 断言：shell 兜底 focus-visible、floatbar 独立环；bite check 实证（删环即红，还原绿） |

## P4 守卫与文档（2026-11-24）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| iOS 刻度棘轮 + 焦点守卫 | `tests/unit/sehuatang-styles.spec.ts` | 6 断言（字号/圆角/令牌作用域/控件高/focus×2），bite check 双证 |
| 文档同步 | `docs/architecture/ios-design-system.md` §6、本文 | 色花堂行 🚧→✅（P1-P4 完成）；例外登记 |

## 刻意的例外（不改，登记在案）

- **NeoDB 按钮四色**：NeoDB 平台品牌色（Primer/Radix dark fills），非浮层语义，AA 对位已有守卫。
- **暗色 Vibrancy 三层与白 alpha 交互态**：ADR-021 材质策略，D1 明确保留（iOS Vibrancy 同源）。
- **wish 渐变亮档 #9a5bc0**（violet-600）：white ink 4.53:1（压线），渐变深档 #8944ab 6.04:1；如需更高可将渐变整体压深一档（独立决策）。
- **UI_COMPONENT fallback hex**：保留旧值作为 var() fallback（未注入 usl 的旧站点行为不变），非当前主题值。
- **primary/brand 不在本文范围**：色花堂主按钮消费的 `--umm-fill-primary` 于 **ADR-037**（legacy 注入层，
  与浮层共享 THEME_VARS）统一为 iOS systemBlue solid pair——旧 indigo 白字仅 4.28:1，不达 AA。

## 颜色语义（D3 已裁决）

2026-11-24 面板裁决：wish 改紫系 + 表面对齐 iOS Grouped；落地记录见上「P2 落地记录」。

## 验证基线

- `npm run ds:check`（对比度/ink 纪律必须保持全绿）。
- `npm run build` + `npm run test:unit`（sehuatang-styles.spec 29 例）。
- sehuatang e2e：`sehuatang-index-overlay`、`sehuatang-list-overlay`、`sehuatang-risk-gate`（P1 落地前基线 3/3 绿）。
- 截图：列表页/首页浅色与深色（存 `.um.agents/tmp/shots/sht-*.png`）。
