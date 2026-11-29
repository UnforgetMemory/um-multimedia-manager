# ADR-034: Douban Shadow DOM 浮层并入 iOS / web-ui 设计语言（分阶段）

- **日期**: 2026-11-22
- **状态**: Accepted（用户面板决策：「全面并入 iOS/web-ui 语言（先出 ADR 再分阶段）」）
- **前置**: ADR-018（三层令牌：static → semantic → 组件层）、ADR-019/020（M3 角色 / on-color 配对）、ADR-021（macOS Vibrancy 暗色）、ADR-022（间距刻度）、**ADR-033（Web 与扩展 SPA 的 iOS 设计语言 = 目标语言）**
- **范围**: `apps/extension/src/scenario/douban/styles/*`（21 个 CSS）+ `overlay/webui-shadow.ts` 的桥接层；**不改** Shadow DOM 架构、不改 css-composer 组合方式、不重命名既有 `--umm-*` 令牌

## 背景

仓库现在有**两套并行设计语言**：

| 面                                     | 表面/色                                              | 圆角               | 字号                     |
| -------------------------------------- | ---------------------------------------------------- | ------------------ | ------------------------ |
| Web + 扩展 SPA（ADR-033）              | iOS Grouped：page `#f2f2f7` / surface `#fff` / 系统蓝 | 10 / 12 / 16       | 固定紧凑刻度 11–24       |
| Douban 浮层（ADR-018/021）             | M3 tone98 底 + 纯白卡；暗色 macOS Vibrancy            | 4 / 8 / 12         | **clamp 流体**（随视口） |
| 浮层内嵌入的 `@umm/web-ui` 组件（现在） | 桥接层把 `--ui-*` 反向绑到浮层色                     | 8 / 12 / 12（收紧） | 32px 控件（收紧）        |

2026-11-22 的 UI 统一波把 SPA / 内容脚本 light-DOM 面板统一到 iOS 语言后，浮层成为最后一块割裂面。用户决策：**浮层也要并入**，方向与 ADR-033 一致；因涉及 44 个 SFC、21 个 CSS 与 `ds:check` 的对偶断言，按「先 ADR、后分阶段」执行。

## 决策

### D1 目标语言 = ADR-033 的 iOS 语言，但**保留浮层的宿主融合策略**

- 采用 iOS 的**几何与排版**：控件 30/36px、圆角 10（控件）/12（弹层）/16（面板）、固定紧凑字号刻度（11/12/13/14/16/20/24）。
- 保留 ADR-021 的**暗色 Vibrancy 三层**与白 alpha 交互态：那是「覆盖在宿主页面上的层」的材质策略，iOS 的 Vibrancy 同源，不冲突。
- 保留浮层的 light DOM 外框（不进 Shadow 的宿主页元素）不受影响。

### D2 令牌名冻结：只改值，不改名

浮层的 `--umm-*` 语义层被 21 个 CSS 与 44 个 SFC 消费。迁移**不重命名任何变量**，只调整 `design-tokens.css` / `breakpoints.css` 里的取值与 `webui-shadow.ts` 的桥接方向；这样回归面收敛为「视觉快照 + 对比度断言」，而不是全仓改引用。

### D3 排版从「流体 clamp」改为「固定紧凑刻度」

ADR-033 D4 已裁定 SPA 保留 11–24 的紧凑桌面刻度而非 iOS 的 17px 正文。浮层当前用 12 档媒体查询 + clamp 把字号放到最大 5.5rem（88px），在 1280–1920 宽的桌面浮层里明显偏大、且与 SPA 不同步。

| 令牌              | 现值（320px → 5120px） | 新值（固定） | 语义                   |
| ----------------- | ---------------------- | ------------ | ---------------------- |
| `--umm-font-xs`   | 10.4 → 16px            | **12px**     | 微标签 / caption       |
| `--umm-font-sm`   | 12 → 20px              | **13px**     | 辅助文字               |
| `--umm-font-base` | 13.6 → 24px            | **14px**     | 正文                   |
| `--umm-font-md`   | 15.2 → 30px            | **16px**     | 卡片/分区标题          |
| `--umm-font-lg`   | 18 → 44px              | **20px**     | 页面标题               |
| `--umm-font-xl`   | 22 → 60px              | **24px**     | 详情主标题             |
| `--umm-font-2xl`  | 28 → 88px              | **24px**（并入 xl） | 大标题（无更高档位）   |

> 档位实现：`breakpoints.css` 的 **media query 里不再覆盖字号**（保留间距/卡片尺寸的自适应），`:host` 基线一次性固定。这样字号不再随视口漂移，间距仍随视口呼吸。

### D4 浮层内 web-ui 组件采用「规范几何」，桥接层不再收紧

`overlay/webui-shadow.ts` 的 `BRIDGE_CSS` 现有：

```css
/* Overlay geometry is one step tighter than the web app. */
--ui-control-sm: 28px;
--ui-control-md: 32px;
--ui-radius-control: 8px;
--ui-radius-popover: 12px;
--ui-radius-panel: 12px;
```

这会让浮层里的 `UiButton` 与 SPA 的按钮**看起来不是一个产品**。迁移后删除这 5 行几何覆盖，`--ui-*` 几何全部回落到 web-ui 规范（30/36、10/12/16）。`--ui-*` 的**颜色**桥接暂时保留（P1 不动色），改为由 P2 反向映射。

### D5 分阶段（每阶段独立可回滚、门禁全绿才进下一阶段）

| 阶段   | 内容                                                                                          | 影响面                                   | 验证                                              |
| ------ | --------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------- |
| **P1** | 几何 + 排版：`design-tokens.css` 圆角改 8/10/16、`breakpoints.css` 字号固定、删除桥接几何覆盖 | 21 CSS 的观感；无引用改名                | `ds:check`、build、Douban e2e、浅/深截图          |
| **P2** | 颜色：浮层语义层改为**从 web-ui iOS 令牌派生**（或补齐等价 static 值），含暗色成对              | `design-tokens.css` 双主题块             | 重新计算全部对比度断言、`ds:check`、截图对比      |
| **P3** | 组件层：逐组件把硬编码 radius/height/font-size 换成令牌；补齐 hover/active/focus-visible 六态 | 44 SFC + 组件级 CSS                      | 逐页截图 + 键盘态抽查                             |
| **P4** | 守卫与文档：`ds:check` 增加「浮层几何/字号必须在 iOS 刻度内」断言；QUALITY/设计文档更新         | 门禁脚本 + docs                          | 门禁自证（bite check）                            |

### D6 不做的事

- 不把浮层改成 Vue + web-ui 组件树（架构不变，仍走 css-composer + 原生 CSS）。
- 不引入 Tailwind 到浮层（内容脚本无构建产物；Shadow DOM 内 `:root`/`@property` 语义不同）。
- 不改宿主页面元素样式（`.umm-*` 作用域纪律，ADR-026 D7）。
- 不在 P1 动颜色：色彩迁移必须同轮重算 AA，混在几何波里会失去可回滚性。

## 影响与风险

- **风险 1：浮层文字整体变小**（桌面端最大档从 88px → 24px）。这是刻意的（与 SPA 对齐、修正「在宿主页里过大」的既有观感），需 P1 截图对比留档。
- **风险 2：圆角变大后部分紧凑卡片出现「过圆」**。P1 只动 3 个半径令牌；若局部组件用硬编码 4px，P3 逐个换令牌时统一。
- **风险 3：e2e 快照/断言依赖字号**。仓库内的浮层断言以结构与文案为主（`x27a/x27b/…`），P1 后全量 Douban e2e 复跑确认。
- **回滚**：P1 仅 3 处文件（`design-tokens.css`、`breakpoints.css`、`webui-shadow.ts`），单 commit 可整体回退。

## P1 落地记录（2026-11-22）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 圆角 4/8/12 → 8/10/16 | `styles/design-tokens.css` | 卡片/控件圆角进 iOS 刻度 |
| 字号 clamp → 固定刻度（移除 12 档媒体查询里的 100 行字号覆盖） | `styles/breakpoints.css` | xs/sm/base/md/lg/xl/2xl = 12/13/14/16/20/24/24px |
| detail 专属档位 3xl/display 固定 24px | `styles/detail.css` | 详情主标题 32px → **24px**（此前是 token 缺失时的 2rem 兜底） |
| 删除浮层几何收紧（control 28/32、radius 8/12） | `overlay/webui-shadow.ts` | 浮层内 `UiButton` = **36px 高 / 10px 圆角**，与 SPA 完全一致 |
| 守卫跟随 | `tests/unit/douban-webui-shadow.spec.ts`、`tests/e2e/x38-search-filter-pagination.spec.ts` | 断言「不再收紧几何」+ 分段控件 32 → 36 |

实测（详情浮层，1280×900）：标题 24px、卡片圆角 12px、web-ui 按钮 36px/10px、评分卡 14px（页面自有硬编码，P3 收敛）。

## P2 落地记录（2026-11-23，状态/反馈/金色族并入 iOS）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 新增 iOS 状态/反馈/星色 static（light+dark 成对） | `libraries/styles/tokens.static.css` | st-wish/doing/done、danger、success-soft、wish-soft、star（值 = web-ui `theme.css` 同名档） |
| 语义层重接线 | `styles/design-tokens.css` | status-done→systemGreen 文字档、watched(在看=doing)→systemBlue、**新增 status-wish/status-wish-soft**、error→danger、success-bg→opaque soft、info→brand、gold-high→iOS star；dark 全对应 |
| 页级覆写删除（回归语义层） | `styles/detail.css` `styles/photos.css` | raw `rgba()` success 族 + status-done/watched 双绿覆写删除；rating-score/bar 改指语义别名 |
| 页级评分文字档统一 | `styles/personage.css` `styles/personage-creations.css` `styles/game-explore.css` | `--umm-rating-score`/裸 gold-800/amber-400 → `var(--umm-rating-gold-text)` |
| 桥接修正 | `overlay/webui-shadow.ts` | `--ui-st-wish` 曾错接 watched（绿）→ 接 status-wish（紫，与徽章 violet 决策同族）；`--ui-st-doing` 接 watched（蓝） |
| wish 语义统一紫系 | `styles/series.css` `styles/detail.css` | series wish 芯片 blue→紫系（soft 底 5.12/5.86）；detail wish 按钮 color→wish 文字档 |
| 死兜底清理 | `styles/interest.css` `styles/series.css` `styles/doulist-detail.css` | `var(--umm-success-bg, rgba(...))` 等死兜底改裸 var |
| 守卫跟随 | `scripts/check-design-tokens.cjs`、`tests/unit/douban-webui-shadow.spec.ts` | 对比度对 48→**61**（全部实测 ≥4.5）；dark gold-text amber-400→ios-star-dark；桥接四态映射钉死 |

### P2 补录（2026-11-23 晚，表面/文字/品牌族）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 新增 iOS 表面/文字/品牌 static（light+dark） | `libraries/styles/tokens.static.css` | ios-page/surface/surface-2/line/line-strong/control-line/ink/ink-soft/muted/brand/brand-fill/brand-strong/brand-soft + dark brand 三档 |
| 语义层表面/文字/链接重接线 | `styles/design-tokens.css` | 表面/边框/三级文字/链接全部指向 iOS 档；`--umm-accent-hover` 暗色 → apple-blue-bright |
| 早期外壳字面量对齐 | `overlay/create-overlay.ts` + `content/styles/tokens.ts` | 首帧预涂 page `#f7f9fc` → **#f2f2f7**、ink/muted/ring 同步 iOS（避免首帧闪旧色） |
| 页级 accent 覆写收口 | detail/genre/photos/book-profile/movie-profile/music-collect/music-profile/user-* /doulists | indigo 600/500/400 → `--umm-static-ios-brand` / `-brand-dark`；仅 NeoDB 品牌四色保留 |
| 对比度守卫 | `scripts/check-design-tokens.cjs` | 新增 8 组 iOS 对（页面/卡面/品牌 fill/brand-soft/暗色 brand），全部 ≥5.14 |

实测（详情浮层）：page `#f2f2f7`、卡片 `#fff`/描边 `#d1d1d6`、主按钮 `#0062cc`；暗色 `#4a9eff` 字、Vibrancy 卡面不变。
## P3 落地记录（2026-11-23，组件硬编码收敛）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 圆角进刻度 | 12 个 CSS | 14px 卡片×12→`var(--umm-radius-md)`(10)、12px 卡片→md、20/18px 胶囊→999px、5/3/1px 微值→999/999 |
| 流体字号 → 固定刻度 | base/homepage/interest/review-detail 等 | clamp/calc/rem 全清零（island input、rec-rating、mark-score-num→48px、watermark 72→48px） |
| 控件高度对齐 | paginator/search/interest/base/detail/photos | 28/32/38px → **30/36px**（同一行同高，web-ui control-sm/md） |
| card-radius 爬坡收敛 | `styles/breakpoints.css` | 12 档 4→20px 视口爬坡（含 5/7/9/11/14/15 越档）删除，固定 **10px**（web-ui `--radius-card`=control 映射）；卡片尺寸 clamp 保留 |
| 图标字形对齐 | photos | 关闭/箭头 glyph 36/32→28（web-ui 图标刻度上限） |
| 键盘态 | `styles/base.css`（既有） | 元素级 focus-visible 规则全页覆盖（BASE_SHARED），六态抽查通过 |
| 遗留字面量清零（P3 补录） | 30 个页面 CSS | 68 处 `border-radius: Npx` → `--umm-radius-sm/md/lg`（4/6→8、8/10→10、12/16→16）；20 处 `font-size: Npx` → `--umm-font-xs/sm/base/md/xl`（11/12→12、13→13、14→14、16→16、28→24）；仅保留 999/9999 胶囊与 48px 展示数字 |

## P4 落地记录（2026-11-23，守卫与文档）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| iOS 刻度棘轮 | `scripts/check-design-tokens.cjs` | 新增「浮层 44 CSS 全量 border-radius/font-size 必须在 iOS 刻度内」断言（573 声明/44 文件；fluid 字号、越档圆角一律 FAIL；bite check 已验证有牙） |
| 文档同步 | `docs/architecture/ios-design-system.md` §6、本文 | Douban 浮层行 🚧→✅（P1–P4 完成）；例外登记见下 |

## 刻意的例外（不改，登记在案）

- **wish/none 徽章填充**（base.css `.umm-status--*`）：violet 渐变/红填充为 round-4 C1 用户裁决，ds:check 锁死；语义紫系（文字档/soft 底）已与徽章同族。
- **NeoDB 按钮四色**：NeoDB 平台品牌色（Primer/Radix dark fills），非浮层语义，AA 对位已有守卫。
- **暗色 Vibrancy 三层与白 alpha 交互态**：ADR-021 材质策略，D1 明确保留。
- **评分金色文字档（light gold-800）**：iOS star 亮色（4.20）不达小字 AA，文字档保持 gold-800（6.11）；暗色已并入 iOS systemYellow。

## 验证基线

- `npm run ds:check`：几何/字号不在其断言面内，但**对比度/层级/ink 纪律**必须保持全绿。
- `npm run build` + `npm run test:unit`（浮层样式有 `global-styles-tokens` / `douban-*` 类断言）。
- Douban e2e：`x27a-douban-homepage`、`x27a-douban-search`、`x27b-douban-movie-game`、`x27b-douban-music`、`x27b-douban-user`、`detail-*`。
- 截图：`detail` / `homepage` / `search` 的浅色与深色（存 `.um.agents/tmp/shots/douban-*.png`）。
