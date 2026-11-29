# ADR-033: Web 管理界面改采 iOS 设计语言（系统色 + Grouped 表面 + Vibrancy）

- **日期**: 2026-11-18
- **状态**: Accepted（用户目标：「实现完整的统一的组件UI设计以及符合视觉美学和色彩正确的设计，参考IOS的设计美学」）
- **前置**: ADR-018 三层令牌（扩展侧）、ADR-019 M3 角色、ADR-020 on-color 配对纪律、ADR-032 web 电影模块视觉基线（本 ADR 取代其「纸感杂志」配色基线）
- **范围**: `apps/web` + `packages/web-ui`（26 个原语、电影墙/详情/标注、记录镜像、组件画廊）

## 背景

`packages/web-ui` 与扩展端是**两套互不连通的设计语言**：

| 面                              | 品牌色                                   | 表面     | 展示字       |
| ------------------------------- | ---------------------------------------- | -------- | ------------ |
| `apps/web` / `@umm/web-ui`      | 暖琥珀 `#92400e`（实底）/ `#f7f4ef` 纸底 | 暖纸白卡 | Georgia 衬线 |
| 扩展 SPA（`tokens.static.css`） | 靛蓝 `#4f6ef7`                           | 冷灰蓝   | 系统无衬线   |

用户目标要求「**统一**」且「参考 iOS 设计美学」。直接照抄 iOS 系统色不可行：
`#007AFF` 对白仅 **4.02:1**、`#FF3B30` 仅 **3.55:1**，用于 12–14px 正文同时违反
WCAG AA 与「色彩正确」硬要求。

## 决策

### D1 系统色分档：每个色相拆「text 档」与「fill 档」

- text 档（文字/图标/焦点环）必须 ≥4.5:1（对卡片与页面底）；
- fill 档（实底）必须与声明的 on-color ≥4.5:1。

实测（脚本计算，见下表「验证」）：systemBlue → text `#0062cc`（白卡 5.80 / 页面 5.20）、
fill `#0066cc` + 白 5.57；暗色 text `#4a9eff`（卡 5.34）、fill `#0a6fdb` + 白 4.87。
（原生的亮蓝 `#0a84ff` 只作暗色文字档的族属参考，**不得**作白字实底——3.65:1。）

### D2 Grouped 表面层级

light：page `#f2f2f7` · surface `#ffffff` · surface-2 `#f0f0f5`（对卡片 1.136）；
dark：page `#000000` · surface `#1c1c1e` · surface-2 `#28282b`（1.158）。
`surface-2` 与 `surface` 的对比度落在原契约 1.12–1.16 区间，未放宽。

### D3 文字三级保留层级差而不是照抄 alpha

iOS 的 secondary/tertiaryLabel 带 60%/30% alpha，浅底只有约 3.5/1.9:1。本 ADR 采用
可访问档：light ink `#1c1c1e`(17.01) / ink-soft `#48484a`(9.12) / muted `#636366`(5.99)；
dark `#ffffff`(17.01) / `#c7c7cc`(10.10) / `#8e8e93`(5.22)。层级步距由
`ui-contrast-modes.mjs` 断言（主−次 ≥2、次−弱 ≥1.5）。

### D4 字体：系统/SF 栈，去掉衬线展示字

`--font-display` 与 `--font-body` 统一为
`system-ui, -apple-system, 'SF Pro Display/Text', 'Segoe UI', 'PingFang SC', …`；
Apple 平台上即 SF Pro。**字号刻度保留紧凑桌面值**（11–24），不采用 iOS 的 17px 正文：
本界面是高密度桌面管理工具（Refactoring UI：刻度按约束设计）。此偏离写入 theme.css 头注。

### D5 几何保留，不追 44pt

控件高度维持 36/30px、圆角 10/12/16；iOS 的 44pt 是触屏最小点按尺寸，桌面保留密度；
390px 视口可达性由既有 target-size / reflow 守卫兜住。

### D6 材质：只有覆盖内容的层可用 Vibrancy

新增 `--ui-material-chrome`（`color-mix` 引用 `--ui-page`，自动明暗翻转）+
`--ui-blur-chrome`（`saturate(180%) blur(20px)`）。当前唯一消费者是应用顶栏
（sticky chrome + 发丝分隔线）。普通卡片/表格/面板保持不透明——每层半透明等于没有层级。
`prefers-reduced-transparency: reduce` 时 chrome 回退不透明页面底。

顶栏全宽 bleed 由 `.shell { overflow-x: clip }` 兜住：`clip` 不建立滚动容器，sticky 不失效，
且不撑大 `documentElement.scrollWidth`（实测 336→320 @320px 视口）。

### D7 动效改用 iOS 曲线

standard `cubic-bezier(0.25,0.1,0.25,1)`（缓入缓出）、emphasized `cubic-bezier(0.2,0.9,0.1,1)`
（减速入场）、exit 不变（加速离场）。时长不变（120/180/240ms），对称纪律不变。

### D8 守卫与断言：值迁移，阈值不动

不改任何对比度阈值（4.5 / 3 / 6.5 / 10 / 1.12–1.16）。只把测试里写死的旧色值
（琥珀/暖纸/旧 ink）按新令牌迁移，并修正两处**角色错认**：
复选框未选中边界是 `--ui-control-line`（不是 line-strong）、选中填充是 `--ui-brand-solid`
（不是 `--ui-brand`）。表选中底色期望按 `bg-brand-soft/50` 的实际合成值更新。

### D9 扩展 SPA 接入同一套组件语言（2026-11-19 补齐）

扩展 popup/options **已经**通过 `libraries/styles/webui.css` 导入 `@umm/web-ui/theme.css`（ADR-035 起该角色并入唯一入口 `libraries/styles/style.css`）
并大量使用 web-ui 原语；若其遗留 shadcn 语义层仍指靛蓝/暖灰，会出现「蓝按钮 + 靛蓝卡片」的
混搭。因此 SPA 的 Tier-2 语义别名改为指向 web-ui 令牌：

- `style.css` 的 `:root`：background/foreground/card/popover/primary/secondary/muted/accent/
  destructive/border/input/ring/primary-container/sidebar-*/brand-accent/status-watched·done/
  surface-secondary/text-tertiary → `var(--ui-*)`；`.dark` 中对应覆盖删除（`data-theme` 自动翻转）。
- `style.css` 层外新增 `html, body { font-family: var(--umm-static-font-body) }`：层内声明实测输给
  Tailwind 层的默认字体列表（popup/options 计算值回落到 Chrome 默认 Segoe/Arial/YaHei）。
  字体值放 Tier-1 而非引用 web-ui 的 `--font-body`：后者属 `@theme inline`，实测按
  「工具类是否使用」条件发射（SPA 里 `--font-display` 为空、`--font-body` 有值），
  一旦有人使用 `font-body` 工具类变量就会消失、body 静默回落。
- popup/options 的 `index.html` 首屏预涂色 `#f7f4ef/#0c0a09`（旧暖纸值）→ `#f2f2f7/#000000`
  （与 `--ui-page` 一致，避免首帧闪回旧设计）。
- `scripts/check-design-tokens.cjs` 的 `checkRefs` **仅对 `style.css`** 允许 `--ui-*`，且必须能在
  `packages/web-ui/src/theme.css` 中解析（拼错仍报红）；`design-tokens.css`（豆瓣 Shadow DOM
  不加载 web-ui 主题）仍只允许 static/local，避免放行运行时解析不到的变量。
- 未动：`tokens.static.css` 的原始色阶与 `tokens.ts`（注入层）、`design-tokens.css`（豆瓣层）——
  注入式第三方页面皮肤保持原 ADR-018/020/021 体系（wish=amber 等语义有独立守卫）。

## 影响与验证

**变更文件**：`packages/web-ui/src/theme.css`、`packages/web-ui/{README,QUALITY}.md`、
`apps/web/src/styles.css`、`apps/web/src/movies/movies.css`、
`apps/extension/tests/unit/web/web-ui-tokens.spec.ts`（材质令牌登记）、
`apps/web/tests/e2e/{ui-probe-helpers.ts,web-ui-invariants.spec.ts}`、
`apps/web/tests/probes/ui-{checkbox-skeleton,icon-button,input,nav,overlay,pagination,rating,select,sidenav,table,tabs}.mjs`、
新增 `docs/architecture/ios-design-system.md`。

| 验证项                                            | 结果                                                                                                             |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run type-check`（5 workspace）               | ✅ 0 error                                                                                                       |
| `npm run web:build`                               | ✅ CSS 73.08 kB / JS 354.35 kB（gzip 112.50）                                                                    |
| `npm run web:probes`                              | ✅ **21/21 探针通过**（两次全量复跑；对比度实测：light 233 对 min 5.2 / dark 233 对 min 4.51）                   |
| `npm run web:e2e`                                 | ✅ **148/148 passed**（8.2m；首轮 147/148，唯一失败为增强对比 muted 口径，修令牌后全量复跑全绿）                 |
| `web-ui-tokens` + `typography-contract`（unit）   | ✅ 7/7                                                                                                           |
| `spa-token-bridge`（unit，新增）                  | ✅ 4/4（bite 自证：改回 static 映射 → 1 红；还原 → 4 绿）                                                        |
| `test:unit` 全量                                  | ✅ **3589 passed**                                                                                               |
| 扩展 SPA e2e（popup-options / x95 / x125 / x130） | ✅ **19/19**                                                                                                     |
| 静态门禁                                          | ✅ doc/size/naming/any/scope/i18n/lint/format/ds/arch 全绿（format 仅 CRLF 提示，不计违规）                      |
| 320px 横向溢出（Playwright 实测）                 | ✅ scrollWidth 336 → **320**                                                                                     |
| 顶栏材质（computed style 实测）                   | ✅ `margin:0`、宽 1440/1440、背景 alpha **0.78**、`backdrop-filter: saturate(1.8) blur(20px)`、`position:sticky` |
| 组件画廊字阶（DOM 实测）                          | ✅ h2 24/700、正文 14/400、分区标题 12/700；刻度外 0 项、字重外 0 项                                             |

**实现注记（顶栏合并）**：宽视图（电影面）原有的
`.shell.shell--wide .topbar { background: color-mix(… 88%); backdrop-filter: blur(14px) }`
是同一角色的第二套材质定义，且在 `padding: 0` 的宽壳上与基础顶栏的负外边距叠加会被
`overflow-x: clip` 裁掉 24px。本轮已改为引用同一组 `--ui-material-chrome` /
`--ui-blur-chrome`、`margin: 0`，并补 `prefers-reduced-transparency` 兜底——
材质只有一个事实源。

## 风险与后续

- 视觉为可感知的整体换肤（用户明确要求）；回滚只需还原 `theme.css` 的颜色块与顶栏规则。
- 扩展端仍是靛蓝体系 → 「统一」尚未跨端完成；按 D9 路线单独立项。
- 材质层 `backdrop-filter` 在低端 GPU 上有成本，已限定单处（顶栏）。
