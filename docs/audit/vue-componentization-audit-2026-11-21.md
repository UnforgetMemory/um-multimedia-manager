# Vue 组件化统一性审计（2026-11-21）

> 触发问题：扩展 options「数据中心」的媒体类型 / 平台筛选曾渲染成原生 `<select>`（圆角胶囊 + 浏览器默认弹层，跨平台外观不可控）。用户要求「全面排查所有的 vue，是否全面统一管理的组件化」。
>
> 范围：`apps/extension/src`（115 个 SFC）、`apps/web/src`（20）、`packages/web-ui/src`（31），共 **166 个 `.vue`**。

## 1. 结论摘要

| 判定项                                             | 结果                                                                   | 证据                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------- |
| 业务 SFC 是否还有原生 `button/input/select/textarea` | **0**（extension）；web 仅 4 处白名单（颜色输入 ×2 / 整卡按钮 ×2 文件） | `options-webui-consumption.spec.ts` / `web-ui-consumption.spec.ts` |
| 原生 `<select>` 是否还存在                          | **0**（全部 `.vue`）；`UiSelect` 自绘 combobox 是唯一实现                | `grep '<select'` 全仓 .vue = 0 命中                       |
| 控件原语是否单源                                    | **是**：31 个 `Ui*` 原语在 `packages/web-ui`，扩展与 web 双端共用        | `packages/web-ui/src/index.ts`（31 export）               |
| 业务组件是否仍有手写控件样式                        | **0 处**（卡面统一走 `UiCard` / `UiDisclosure variant="card"`）          | 见 §4                                                     |
| 遗留 shadcn 目录                                    | 由 **23 → 6 个**（15 个无消费方目录删除 + `card`/`separator` 适配层被 Ui* 直连取代，见 §5）                  | 逐目录引用计数                                           |

## 2. 本轮修复的真实缺陷（不是"看起来丑"，是坏掉）

1. **构建失败（阻断级）**：`libraries/ui/separator/Separator.vue` 同一元素写了两个 `v-bind`（`v-bind="delegatedProps"` + `v-bind="$attrs"`），Vue 编译器报 `Duplicate attribute` ⇒ `npm run build` / `dev:build` 直接失败。**dist 因此停留在旧构建**——用户看到的仍是原生 `<select>`。已合并为单次 `v-bind="{ ...delegatedProps, ...$attrs }"`。
2. **原生控件外观泄漏**：全仓 Tailwind **不引入 preflight**（apps/web `tailwind.css`、扩展 `webui.css` 均刻意只取 theme+utilities）。因此任何 `<button>` 若没写 `border-0`，会带出浏览器默认 `2px outset` 边框。`UiDisclosure` 触发按钮正是如此——`UiStates` 探针的 `ua.light/dark` 断言当场抓到（"更多影片信息" 按钮 `border: 2px outset`）。
3. **无效态下拉无 hover 反馈**：`UiSelect` 的 `invalid` 分支只有 `border-danger → hover:border-danger/80`，色差小到探针判 `state.*.hover.select-invalid — no visible change`。已补 `bg-danger-soft/30 → /50`，无效态同时有底色与描边两级指示。
4. **探针自身缺陷**：`ui-surfaces.mjs:324` 在 Node 侧引用浏览器全局 `Node.DOCUMENT_POSITION_FOLLOWING` ⇒ `ReferenceError`，整支探针从未跑完。改为常量 `4`（并留注释）。

## 3. 下拉（UiSelect）视觉整改

| 项           | 之前                            | 现在                                                        |
| ------------ | ------------------------------- | ----------------------------------------------------------- |
| 弹层最小宽度 | = 触发器宽度（窄筛选药丸 → 143px 窄签） | `max(触发器宽, 200px)` 并按内容放宽，上限 360/视口           |
| 行高         | 32px                            | **36px**（与控件同高，点按更稳）                             |
| 行内边距     | `px-2.5` + 面板 `p-1`            | `px-3 py-1.5` + 面板 `p-1.5` + 行间距 `gap-0.5`              |
| 选中态       | 仅加粗 + 对勾（颜色单指示）      | **底色 `bg-brand-soft` + 品牌色文字 + 加粗 + 对勾**（多指示） |
| 触发器打开态 | 无区别                          | `border-brand`                                              |
| 弹层滚动     | `overflow-y-auto`               | 追加 `overscroll-contain`                                    |

## 4. 逐面清单

### 4.1 扩展 SPA（options / popup）

- 控件：`UiButton / UiInput / UiSelect / UiSwitch / UiTextarea / UiSegmentedControl / UiNav / UiDisclosure / UiAlert / UiConfirmDialog / UiToaster` 全覆盖。
- 组合层：`Card / CardHeader / CardContent / Separator` 是 **指向 `@umm/web-ui` 的薄适配**（`apps/extension/src/libraries/ui/card/*`、`separator/Separator.vue`），保留旧导入路径是既定迁移协议（AGENTS.md「app 侧原路径改薄再导出」）。
- 扩展自有复合组件（合理保留）：`SectionContainer / SectionHeader / SettingRow / StatCard / StatsGrid / PlatformSearchForm`——它们组合 Ui 原语，不含裸控件。
- **仍需处理**：`UiDisclosure` 的卡面样式曾以 `class="rounded-... border ... bg-surface"` 在 2 处重复；已内建 `variant="card"`，调用点改为声明式。

### 4.2 内容注入（scenario/douban、sehuatang）

- 115 个扩展 SFC 中 0 个裸 `<button>`；Douban 32 页全部经 `Umm*` 组件（`UmmPaginator / UmmUserBar / UmmStatBar / UmmDynamicIsland / UmmPageLinks`）。
- 这些页面在 Shadow DOM 内使用独立 `design-tokens.css`（不加载 web-ui 主题），属 ADR-018/020 体系，**不在本次统一范围**，但也无原生控件。

### 4.3 apps/web

- 20 个 SFC 全部消费 `Ui*`；仅 4 处白名单原生控件（2 个 `<input type="color">`、`PosterCard` 与 `TvSeriesBrowser` 的 3 个整卡 `<button>`），均在 `web-ui-consumption.spec.ts` 登记了理由。

### 4.4 packages/web-ui

- 31 个原语，25 个文件含原生控件（原语自身实现，符合"只有原语可以持有裸控件"的守卫）。

## 5. 遗留债务处置（2026-11-21 经用户确认后执行）

`apps/extension/src/libraries/ui/` 下 **15 个目录已无任何消费方**（含删除其余目录后才变成孤儿的 `button`），已整目录移除：
`alert`、`button`、`dialog`、`form-field`、`icon-button`、`input`、`label`、`loading-button`、`nav-item`、`option-picker`、`segmented-control`、`select`、`stats-grid`、`switch`、`tooltip`。
（删除前备份于 `.um.agents/tmp/ui-dead-dirs-20261121/`；`orphan-tests-baseline.json` 同步 prune。）

保留的 6 个目录全部仍有消费方，且均为扩展自有复合件/语义不兼容的适配：
`badge`(2) · `card`(11) · `platform-search-form`(2) · `section-container`(6) · `section-header`(5) · `separator`(2) · `setting-row`(1) · `stat-card`(1)。

其它：
- ~~`manual-add-panel.ts` 原生 `<select>`~~ → 已改为 **0–10 分段按钮**（`.umm-rating-pick`，`role="group"` + `aria-pressed` + 左右箭头），内容脚本侧不再有原生下拉。
- `src/scenario/douban/pages/detail/App.vue` 631 行超限 → 已抽出 `components/DetailPhotoGrid.vue`（剧照墙），现 591 行；`size:check` 全仓 PASS。

## 6. 验证

| 门禁                                       | 结果                              |
| ------------------------------------------ | --------------------------------- |
| `npm run type-check`（5 workspace）        | ✅ exit 0                          |
| `npm run build` / `dev:build`              | ✅ exit 0（修复后首次通过）        |
| `npm run test:unit`（全量）                | ✅ **3601 passed**                 |
| `npm run lint` / `any:check` / `naming:check` / `doc:check` | ✅ |
| `web:probes`（21 支）                      | ✅ 除 2 条 console 502（本地未起 API，环境性） |
| options/popup e2e（x48/x125/x130/x131/popup-options） | ✅ 28 passed            |
| `format:check`                             | ✅（仅 CRLF 提示，不计违规）       |
| `size:check`                               | ✅ 全仓 PASS（detail/App.vue 已降至 591 行） |

## 7. 截图证据

- `.um.agents/tmp/shot-rating-open.png`（浅色，8 选项展开）
- `.um.agents/tmp/shot-rating-dark.png`（深色）
- `.um.agents/tmp/shot-overview-bottom.png`（`UiDisclosure variant="card"`）
- `.um.agents/tmp/shot-manual-add.png`（手动添加面板 0–10 分段评分，无原生弹层）
## 8. 续轮（2026-11-22）：统一视觉语言与死类清理

### 8.1 结构性收敛

- `libraries/ui/card`、`libraries/ui/separator` 两个纯转发适配层删除，13 个消费点改为直接 `UiCard/UiCardHeader/UiCardContent/UiSeparator`（备份：`.um.agents/tmp/ui-adapters-removed-20261122/`）。适配层目录 8 → **6**。
- `SettingRow` 由「卡中卡」（`rounded-lg border p-3`）改为 iOS Grouped List 行：一条 `border-t` 分隔线 + 标题 ink/说明 muted + 更紧的行内间距。

### 8.2 死类清理（真实缺陷）

- `umm:text-primary-content` / `umm:text-secondary-content` / `umm:text-tertiary-content` / `umm:text-fill-muted-foreground` 等**在构建产物中不存在**（`style.css` 只给 `umm:` 前缀体系生成自有令牌；这些类既无 Tailwind 主题名，手写规则也未带前缀）⇒ 文字颜色实际靠继承，"次要文字该灰不灰"。10 个 SFC、39 处替换为 `text-ink` / `text-muted`。
- 另有 4 处 `umm:` 前缀误用 web-ui 独有令牌（`umm:text-ink` / `umm:text-muted` / `umm:bg-surface` / `umm:border-line`），同样无规则，改为无前缀（web-ui 工具层由 `webui.css` 生成）。

### 8.3 控件与排版对齐

- `UiInput` / `UiTextarea` 内文从 14px 收到 **13px**，与 `UiSelect`、`UiButton(md)` 统一。
- 数据同步页：`SyncTab` 改用 `SectionContainer max-w-2xl` 且子页签 `self-start`（此前 flex 列把 `inline-flex` 的分段控件拉成 1232px 全宽）；`WebDAVTab` 由 `max-w-3xl` 收到 `max-w-2xl`，全站卡片宽度统一 672px。
- `SettingsTab` 手写容器换 `SectionContainer`（与其他 tab 同源）。
- `LocalMirrorTab`：说明文字降为 `text-ui-small text-muted`，两个全宽主按钮改「保存=secondary / 同步=primary」，消除双主按钮。

### 8.4 新增守卫（防复发）

- `template-consistency.spec.ts`：
  - 「模板里用到的组件都真的导入了」扩展到**扩展 SPA**（options/popup/feature/libraries-ui），并识别 `defineAsyncComponent` 等本地组件绑定；
  - 新增「SFC 首个块之前没有游离内容」——本轮 codemod 曾把 5 个 SFC 的 `import` 插到 `<script setup>` **之外**，Vue 静默忽略 ⇒ 卡片样式整体消失，而 `vue-tsc`/构建全绿。bite check 已实证：人为插入块外 import → 该守卫变红。
- 修复 `apps/web/src/RecordDetailDialog.vue` 的同类存量问题（文档注释块在 `<script>` 之外）。

### 8.5 验证

- `test:unit` 全量 **3603 passed**；`web:probes` 21/21；`type-check`/`build`/`size`/`naming`/`doc`/`any`/`isolation`/`console`/`cjk`/`i18n`/`lint`/`format` 全绿。
- 截图证据：`.um.agents/tmp/shots/`（6 tabs + 3 sync 子页 + popup + 深色 settings/sync）。
## 9. 续轮（2026-11-23）：前缀体系与角标语义

### 9.1 Tailwind 前缀体系移除（ADR-035）

- `style.css` 收敛为 SPA 唯一 Tailwind 入口（无前缀），删除 `webui.css`；13 文件 **419 处** `umm:` 前缀剥离。
- 产物核对：无 `.umm\:` 规则；大 CSS chunk 109 → **91KB**；`.flex` / `.text-ui-title` / `:where(.dark` 均在。
- 新增守卫「SPA 不得再用 `umm:` Tailwind 前缀」（存储键白名单），bite check 实证。

### 9.2 角标语义统一（legacy Badge → UiBadge）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| `UiBadge` 增色调档 | `packages/web-ui/src/badge/Badge.vue` | `tone: neutral/brand/**success**/**warning**/**danger**`（soft 底 + 同族墨色），导出 `BadgeTone`；几何仍 11px/pill |
| WebDAV 配置状态 | `WebDAVTab.vue` | `<Badge variant="success|warning">` → `<UiBadge tone="success|warning" :dot="false">`，实测 11px、`warn-soft` 底、`warn-ink` 字 |
| 关联查询结果 | `LinkedTab.vue` | 平台标签 → `<UiBadge :dot="false">`；状态实底药丸 → `<UiBadge :status="...">`（状态色改由 `--ui-st-*` 圆点表达，与记录状态语义同源）；删除已无消费者的 `getStatusColor` |
| 旧组件删除 | `libraries/ui/badge/` | 删除（备份 `.um.agents/tmp/ui-adapters-removed-20261123/`）；`libraries/ui` 剩 5 个 app 复合件 |
| 守卫 | `options-webui-consumption.spec.ts` | WebDAVTab 增 `mustNotImport '@/libraries/ui/badge'`；新增 LinkedTab 契约（`<UiBadge` / `:status=` / 不得有 `getStatusColor`） |

> 语义修正（有意为之）：LinkedTab 旧 `getStatusColor` 把 1（想看）与 3（在看）都画成蓝色实底，与记录状态体系不一致；迁移后 1→wish（紫）、2→done（绿）、3→doing（蓝），由 `UiBadge` 的 `--ui-st-*` 圆点表达。

### 9.3 遗留

- `class-variance-authority` 依赖已无消费者（badge 是最后一个），可在下次提交批次一并移除（需 `npm install` 更新锁文件）。
## 10. 续轮（2026-11-23 晚）：空态 / 加载态 / 错误态统一

| 状态 | 之前 | 现在 |
| ---- | ---- | ---- |
| 空态 | 3 套写法：居中纯文字、虚线框、内联小行 | **`UiEmptyState`**（新增 `compact` 变体，卡内/折叠面板内 py-8）：PlatformPanel「暂无数据」、OverviewStatsPanel「无记录」、LinkedTab 两处（无关联 / 库中无记录） |
| 加载态 | 手写 `animate-pulse` 块（概览 4+3 个、SyncTab 3 个）、spinner 行 ×2、popup 上脉冲数值 | **`UiSkeleton`**：概览 KPI/图表骨架 = `UiCard + UiSkeleton`、SyncTab fallback 一张卡、popup StatCard / 总记录数值位；查询中行统一为 `UiAlert tone="info"` + `#icon` spinner 槽（`UiAlert` 新增 icon 插槽） |
| 错误/结果态 | RatingTab 5 种自绘状态行（蓝调色板、dark: 双写、红色软底…） | **`UiAlert` 四态**：parse-ok→success、parse-err→error、querying→info(spinner)、viewed→success、found/notfound→info；删除 4 个已无消费者的图标导入与 `dark:` 双写 |
| 提示文字 | `text-ui-body`（14px）与字段 hint（12px）混用 | 同步页三处说明统一 `text-ui-small text-muted` |

守卫：`options-webui-consumption.spec.ts` 扩到 4 个新契约（RatingTab `<UiAlert`、LinkedTab `<UiAlert>/<UiEmptyState>`、PlatformPanel `<UiEmptyState>`、OverviewTab `<UiSkeleton>`）。

验证：`test:unit` 全量、SPA e2e 40（含 popup/options 全交互）、静态门禁全绿；截图 `state-empty-bottom.png`（无记录空态）、`badge-webdav.png`。

## 11. 续轮（2026-11-25）：legacy 注入层并入 iOS + web 首屏性能 + 响应式 composable 收口

### 11.1 基线收口（真红，非伪红）

- `global-styles-tokens.spec.ts` 暗面 accent pin 仍是 ADR-036 P2 前的 `#9ba8f0` → `#4a9eff`（真红）。
- `check-design-tokens.cjs` 在 ADR-036 P2 追加条目后未跑 oxfmt → `format:check` 恒红；LF 归一树跑 oxfmt 回写后 PASS。
- **ADR 编号撞车**：`ADR-035-spa-single-tailwind-entry-no-prefix` 与 `ADR-035-sehuatang-overlay-ios-design-language` 同号；按创建时间序把后者改为 **ADR-036**（8 文件 ~17 处引用同步），并清掉其重复粘贴的 P1 表与过时「P2 待裁决」段。

### 11.2 legacy light-DOM → iOS（ADR-037）

| 类别 | 旧 | 新 | 结果 |
| --- | --- | --- | --- |
| primary 实底 | indigo `#4f6ef7→#3a55ec`（白 4.28:1 ✗） | `#0066cc→#0057ad`（白 5.57/7.08）；dark `#0a6fdb`（4.87） | 全站按钮/NeoDB 默认钮/色花堂主按钮统一 systemBlue |
| 状态文字档 | green-700/red-700 等 | iOS `st-done`/`danger`（light 5.39/6.10、dark 8.61/6.03） | 填充族不动（C1 锁定） |
| doulist 模态 | 41 个 role pre-iOS 调色板（muted `#5d6a81` 4.17:1 ✗） | iOS Grouped 表面 + 三级文字 + 品牌 + 选中/已看绿；onAccent dark 改白 | 修 AA 缺陷；圆角 14→16、控件 8→10、字号 17/13.5/14.5/11.5→16/13/14/12 |
| 全站 toast | indigo/旧 rgba 渐变、350ms 曲线 | iOS 反馈实底（白墨 5.39/6.10/5.57/4.87）+ 240ms standard | — |
| 色花堂 ☰ 菜单 | fluid `clamp()`、32px/8px（逃过 ADR-036 P1） | 16/14px、30px 控件、10px 圆角 | handler 层漏网补齐 |
| 附带清理 | — | `COLOR_SURFACE_LIGHT` → `#f2f2f7`；删 3 枚 amber wish dead token；删未定义 `--umm-overlay-border-strong` 间接层 | — |

守卫：`ds:check` 对比度 **71→80 对** + legacy-primary=systemBlue + toast iOS 调色板守卫（bite 实证）；
新增 `doulist-theme-ios.spec.ts` 4 例（钉值/pre-iOS 泄漏禁令/承载面对比度）。刻意不动：暗色 Vibrancy 表面/文字（ADR-021/036 Accepted，需单独裁决）、NeoDB 品牌、状态填充渐变、B站/YouTube 站点仿色。

### 11.3 web 首屏性能（ADR-038）

- GalleryView 生产 tree-shake、详情/四个对话框 `defineAsyncComponent` + `v-if` 懒挂载：首屏静态入口 JS **110.1→96.5 KiB gzip（−12%）**，产物总量 112.0 ≤120 预算。
- 启动取数：默认电影视图不再请求 stores/records；`activeStore` watcher 成为唯一装载路径（旧实现 `/api/records` 两次）；新 `records-view.ts` + 6 例单测，咬合实证。
- 首屏 4 张海报 `eager+fetchpriority=high+decoding=async`；首屏外卡片成对 `content-visibility`+`contain-intrinsic-size`；Intl 缓存。
- 验证：`web:e2e` **148 passed**、`web:probes` **21/21 / 1045 断言**、`web:build` exit 0；未动阈值。

### 11.4 响应式 composable 收口（ADR-039）

- `useStorageMirror`（3 个同步页签，~95 行重复 → 1 个 composable；`x26b` 字面锁改为委托契约锁）。
- `useUnsavedGuard`（MovieDetail/CreateMovieDialog，~35 行重复；MovieDetail 599→582）。
- 新 spec 7+6 例 + 4 项 bite 实证；**拒绝** `useMediaQuery`/`useBreakpoint`（0 视口断点消费方，布局 CSS-first）。

### 11.5 battery 抓到并修掉的两个真缺陷

- `restore-cli.listBackupsFor` 撞 mtime 后退回名字升序 → `pre-v10` 排到 `pre-v11` 前；改按文件名内 ISO 时间戳排序，单测用 `fs.utimesSync` 强制同 mtime 做确定性回归（bite 实证）。
- `template-consistency.spec.ts` 的本地绑定正则漏掉带类型注解的 `const X: Component =` → 假红；放宽正则。
- `web:probes` 的 `meta.readme.types` 抓到 ADR-035 角标波遗留的 README 公开类型缺 `BadgeTone` → 补 README 后 21/21。

### 11.6 本轮终态

`type-check` exit 0；静态门禁 14 项全绿（arch/ds/scope/naming/size/doc/orphan/any/isolation/console/cjk/i18n/lint/format）；`test:unit` **3639 passed / 0 failed**；`web:e2e` 148；`web:probes` 21/21；扩展 e2e 冒烟 9 + SPA 20 passed；扩展与 web build exit 0。**未提交未推送。**

## 12. 续轮（2026-11-25，轮 2）：视频浮层/列表徽章并入 iOS + legacy 浏览器级探针

### 12.1 ADR-040 视频浮层（Bilibili/YouTube）+ 列表徽章

| 类别 | 旧 | 新 |
| --- | --- | --- |
| 状态 fill 四档（4 模块 + 两站点列表徽章共享） | `#4d5870` slate / `#b45309` amber / `#047857` green-700 / `#2563eb` blue-600 | `#69696e` / **`#8944ab`（wish 紫，ADR-036）** / `#1b7a3d` / `#0066cc`；白墨 5.46/6.04/5.39/5.57 |
| 深色宿主卡徽章/非激活文字 | 直接用 fill 档 → 深卡仅 **2.4–3.5:1**（AA 缺陷） | 新增 `STATUS_TEXT_COLORS_DARK = #98989d/#bf8be0/#4cd07d/#64b5ff`；深卡 4.88–7.09、浅卡 5.39–6.04 |
| 几何/排版/动效 | FAB 圆角 14、badge 9/10px、按钮圆角 8、过渡 0.25/0.2/0.15s | FAB **12**、badge **8/11px**、按钮 **10**、过渡 **240/180/120ms + iOS 曲线** |
| 列表徽章字体 | Microsoft YaHei / Roboto 硬编码 | **`inherit`**（L3 注入纪律） |

刻意保留：`ThemeVars` 站点仿色（宿主 chrome 设计意图）。守卫：ds:check 新增色板守卫（值钉死 + 旧调色板回退即红 + dark 文字档成对），新增 `video-overlay-ios.spec.ts` 7 例（含白墨/深卡/浅卡三组真实对比度）；bite 双证（旧调色板 → ds 2 红 + spec 3 红，还原全绿）。

### 12.2 ADR-037 浏览器级 computed-style 探针（收口风险 #2）

`imdb-detail-roundtrip.spec.ts` 新增 e2e 用例：真实 Chromium + 真实宿主页，按 `umm:appearance` 切主题后量
`--umm-accent`（#0062cc / #4a9eff）、主按钮实底（浅：渐变 rgb(0,102,204)→rgb(0,87,173)；深：平铺 rgb(10,111,219)）、
面板表面（白 / #1f2531 vibrancy 例外）、done 文字档（#1b7a3d / #4cd07d）、dark secondary（#a9b4c6）；
bite 实证（primary 改回 indigo → 1 红，还原 → 绿）。至此 legacy 注入层值正确性从「ds:check 对比度 + 纯函数单测」
升级到「层叠后的 computed style」；剩余仅 headed 截图人工视觉验收。

### 12.3 轮 2 终态

`type-check` exit 0；13 项静态门禁 ALL PASS（ds/arch/scope/naming/size/doc/orphan/any/isolation/console/cjk/i18n/lint/format）；
`test:unit` **3646 passed / 0 failed**（含新增 7 例）；扩展 e2e（imdb 4 含新探针 + bilibili 千卡）5 passed；
扩展 build exit 0（bilibili.js 49.46 kB / youtube-homepage.js 54.51 kB，预算内）。**未提交未推送。**

## 13. 续轮（2026-11-25，轮 3）：apps/web 轻量 i18n 运行时（ADR-041）

vue-i18n 是首屏最大单笔可移除依赖（审计：原始包与 runtime 包同大；本 SPA 只用查表/`{name}` 插值/
英语 2 形态复数/响应式 locale）。改为 ~80 行自研运行时 `apps/web/src/i18n.ts`：

| 项 | 结果 |
| --- | --- |
| 首屏静态入口 JS | **93.3 → 75.9 KiB gzip（−17.4 KiB，−18.7%）**；raw 273.9 → 218.8 KiB |
| JS 全部 chunk 之和 | 112.0 → **94.6 KiB gzip / 277.4 KiB raw**（预算 120/400 未动） |
| 接线 | 23 个 SFC/TS 只改 import 路径；`main.ts` 去掉 createI18n 插件、挂载前 `setLocale(...)`；词典三语文件零改动 |
| 测试 | `web-locales.spec` 改为「用本项目运行时测词典」+3 例运行时语义（11 passed）；bite：删英语复数选择 → count=2 红 |
| 全量验证 | `web:e2e` **148 passed**、`web:probes` **21/21 / 1045 断言**、`test:unit` **3649 passed / 0 failed**、13 项静态门禁 ALL PASS、`build` exit 0 |

语义收窄（登记）：不支持 linked messages / 自定义 plural rule / number·datetime formats（全仓零消费）；
`vue-i18n` 依赖声明仍在 apps/web/package.json（删需锁文件更新 + 依赖治理授权，清理批次候选）。
**未提交未推送。**

## 14. 续轮（2026-11-25，轮 4）：测量 composable 收口 + legacy 死负载清理（ADR-042）

### 14.1 `useMeasuredElement`（3 消费方）

UiTabs / UiSegmentedControl / UiTable 三处逐行同构的「挂载首测 + ResizeObserver + fonts.ready +
依赖 watch 复测 + 卸载清理」收口为 `packages/web-ui/src/composables/use-measured-element.ts`；
**只抽象触发时机，几何计算留在原语**（Tabs rect 偏移 / Segmented 扣容器边框 / Table 滚动溢出）。
options 精确保留原行为：`afterFonts` 默认 true（Table 关）、`windowResize` 默认 false（Table 开）、
`watchSources` 依赖源。index/README 登记为公共行为基元（组件原语仍 31，探针 meta 不受影响）。

### 14.2 `REVIEWS_BADGE_STYLES` 死负载删除

60 行 `.umm-status--*` 曾被拼进**每个注入页**的 `ALL_STYLES`，但 light-DOM 零消费者：这些类只出现在
豆瓣 Shadow DOM（权威样式 `scenario/douban/styles/base.css`，wish/none 语义由 ds:check 反向守卫），
而 Shadow DOM 不继承 document 级注入。删除后按需子集 12→11 块，**content.js 219,750 → 218,311 B（−1,439 B）**。

### 14.3 守卫与咬合

新 spec `web-ui-measured-element.spec.ts`（6 例：首测+observe+unmount disconnect / RO 回调 /
windowResize 开·关·卸载移除 / watchSources / afterFonts 开·关 / 目标 null），
bite 实证（删 `observer?.disconnect()` → teardown 红，还原 6 绿）。死负载删除由 subset spec
（11 块标记 + 顺序 + 严格小于全量）与产物体积体现。

### 14.4 轮 4 终态

`type-check` exit 0；13 项静态门禁 ALL PASS；`web:probes` **21/21、1045 断言、0 重试（210s）**；
`web:e2e` **148 passed（6.9m）**；`test:unit` **3655 passed / 0 failed**（含新增 6 例）；`build` exit 0。
**未提交未推送。**

## 15. 续轮（2026-11-25，轮 5）：Core Web Vitals 真实加载体验守卫（ADR-038 D7）

新增 `apps/web/tests/e2e/web-cwv.spec.ts`（3 例，真实 Chromium + 生产构建 + 真 server）：

| 用例 | 守什么 | 实测/证据 |
| --- | --- | --- |
| 电影墙启动 | `PerformanceObserver` 采 FCP/LCP/CLS；LCP 必须存在且 ≤2.5s、CLS ≤0.10 | FCP=LCP≈80ms、CLS=0.000（阈值含无头余量） |
| 测量自证 | 注入 120px 位移 → CLS 必须增加（防 observer 静默失效的假绿） | 自证通过 |
| 海报优先级契约 | 首屏 4 张 `eager+fetchpriority=high+decoding=async`、其余 `lazy+async`、`index≥12` 才 `mv-card--deferred` | 16 张卡（内联 1x1 GIF）逐张断言 |

**本轮抓到的真陷阱**：`layout-shift` 的 `observe()` 不支持 `buffered: true`，会抛 `NotSupportedError` 并让
整个 `addInitScript` 静默终止 → CLS 恒 0 的假绿（阈值断言照样绿）。改法：两个 observer 独立 `try/catch`、
layout-shift 不带 buffered。另登记诚实边界：电影墙是页尾布局，小数据集 CLS 结构性≈0，守卫价值在
「未来 hero/顶部改动造成的位移」。

QUALITY 登记新 spec，Web e2e 计数 148→**151**。轮 5 终态：`web:e2e` **151 passed（7.0m）**、
`web:probes` **21/21 / 1045 断言**、`test:unit` **3655 passed / 0 failed**、`type-check` 0、
13 项静态门禁 ALL PASS、`build` 0。**未提交未推送。**

## 16. 续轮（2026-11-25，轮 6）：Options 查询状态机收口（ADR-043）

RatingTab / LinkedTab 各自 ~55 行的「输入→识别→防抖查库→三态/失败」状态机收口为
`entrypoints/options/use-record-lookup.ts`：

| 项 | 结果 |
| --- | --- |
| 状态机所有权 | 解析/自动识别/防抖/在途守卫/结果·已查·加载三态/失败清空 → composable；页签只保留页面特有查询（单条 vs linkedIds 批量）与失败 toast |
| fail-closed | `query` 只收到 parse 成功的 target；无效输入不查库、不进入「已查无记录」空态 |
| 测试升级 | 新 spec 9 例（bite：删错误 reset → 2 红）；`options-query-feedback` / `options-tabs-parse` 源码锁迁移为「委托 + 唯一实现」；`x95` 新增 **LinkedTab 首个点击级 e2e** 2 例（空库落「库中无记录」；真实 DB_PUT + linkedIds 的 bulk 关联读取） |
| 终态 | `type-check` 0；定向单测 15 + 43；`x95` **11 passed（17.6s）**；`test:unit` **3664 passed / 0 failed**；13 项静态门禁 ALL PASS；`build` 0 |

**未提交未推送。**

## 17. 续轮（2026-11-25，轮 7）：legacy 暗面并入 iOS Grouped（ADR-044）

收口 ADR-037 D8 的最后一个设计例外，同时不修订已 Accepted 的 ADR-036 P2 记录：

| 项 | 做法 |
| --- | --- |
| legacy 注入层暗面 | raised `#1f2531→#28282b`（新增 static `ios-surface-2-dark`）、hover `→#3a3a3c`（vibrancy-2）、secondary `→#c7c7cc`（新增 static `ios-ink-soft-dark`）、muted `→#8e8e93`（新增 static `ios-muted-dark`）；page 档 `#1c1c1e` 不动 |
| 色花堂兼容 | `uslVarsForHost()` 末尾追加 `:host(.umm-theme--dark)` compat 覆盖，逐值还原 ADR-036 P2 的 4 个 Vibrancy 值（同选择器后出现⇒层叠胜出）；观感零回退 |
| 守卫 | ds:check 对比度 **80→84 对**；global-styles-tokens 暗面 pin；sehuatang-styles 新断言（顺序+逐值）；imdb 浏览器级探针改量新值；bite 双证（muted 回退→ds 1 红；compat 漂移→sehuatang spec 红） |
| 终态 | ds:check 84 对全绿；定向单测 64；e2e imdb+sehuatang **6 passed（9.2s）**；`test:unit` **3665 passed / 0 failed**；13 项静态门禁 ALL PASS；`build` 0 |

**未提交未推送。**

## 18. 续轮（2026-11-25，轮 8）：UiTooltip 原语（ADR-045，组件库具名缺口收口）

按 modern-web-guidance `interest-triggered-tooltips` 的降级路径实现（`popover="hint"`/`interestfor` 需 Chrome 149，
基线 119；Anchor Positioning 亦超基线 → JS 定位）：

| 项 | 结果 |
| --- | --- |
| 机制 | `popover="manual"` 进 top-layer（不被抽屉/滚动容器裁切）+ 自管 hover/focus/Escape；上下翻转、水平夹取、scroll/resize 重定位 |
| a11y | 触发器须已有可访问名；默认不挂 aria-describedby（重复名字不重复播报），`describedby` 用于额外信息；Escape 不移动焦点；指针可移入气泡（WCAG 1.4.13） |
| 视觉 | 全走既有令牌：`bg-ink`/`text-page` 反相（15.25/21:1）、`rounded-popover`、`text-ui-small`、`shadow-popover` |
| 消费方 | MovieDetail 图标关闭、MediaHeader 快捷键提示（describedby）、ShortcutsHelp `?`；Gallery 两模式示例 |
| 守卫 | 新探针 `ui-tooltip.mjs` **25 断言**；计数四源 21→**22 探针 / 1045→1070 断言**；ui-states meta 原语 31→**32**；bite 双证（删 Escape keydown → 超时红；删 describedby → aria 红） |
| 终态 | `web:probes` **22/22（228s）**；`web:e2e` **151 passed（8.2m）**；`test:unit` **3665 passed / 0 failed**；13 项静态门禁 ALL PASS；`build` 0 |

**未提交未推送。**
