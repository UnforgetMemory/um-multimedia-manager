# Vue 组件化统一性审计（2026-11-21）

> 触发问题：扩展 options「数据中心」的媒体类型 / 平台筛选曾渲染成原生 `<select>`（圆角胶囊 + 浏览器默认弹层，跨平台外观不可控）。用户要求「全面排查所有的 vue，是否全面统一管理的组件化」。
>
> 范围：`apps/extension/src`（115 个 SFC）、`apps/web/src`（20）、`packages/web-ui/src`（31），共 **166 个 `.vue`**。

## 1. 结论摘要

| 判定项                                               | 结果                                                                                        | 证据                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 业务 SFC 是否还有原生 `button/input/select/textarea` | **0**（extension）；web 仅 4 处白名单（颜色输入 ×2 / 整卡按钮 ×2 文件）                     | `options-webui-consumption.spec.ts` / `web-ui-consumption.spec.ts` |
| 原生 `<select>` 是否还存在                           | **0**（全部 `.vue`）；`UiSelect` 自绘 combobox 是唯一实现                                   | `grep '<select'` 全仓 .vue = 0 命中                                |
| 控件原语是否单源                                     | **是**：31 个 `Ui*` 原语在 `packages/web-ui`，扩展与 web 双端共用                           | `packages/web-ui/src/index.ts`（31 export）                        |
| 业务组件是否仍有手写控件样式                         | **0 处**（卡面统一走 `UiCard` / `UiDisclosure variant="card"`）                             | 见 §4                                                              |
| 遗留 shadcn 目录                                     | 由 **23 → 6 个**（15 个无消费方目录删除 + `card`/`separator` 适配层被 Ui* 直连取代，见 §5） | 逐目录引用计数                                                     |

## 2. 本轮修复的真实缺陷（不是"看起来丑"，是坏掉）

1. **构建失败（阻断级）**：`libraries/ui/separator/Separator.vue` 同一元素写了两个 `v-bind`（`v-bind="delegatedProps"` + `v-bind="$attrs"`），Vue 编译器报 `Duplicate attribute` ⇒ `npm run build` / `dev:build` 直接失败。**dist 因此停留在旧构建**——用户看到的仍是原生 `<select>`。已合并为单次 `v-bind="{ ...delegatedProps, ...$attrs }"`。
2. **原生控件外观泄漏**：全仓 Tailwind **不引入 preflight**（apps/web `tailwind.css`、扩展 `webui.css` 均刻意只取 theme+utilities）。因此任何 `<button>` 若没写 `border-0`，会带出浏览器默认 `2px outset` 边框。`UiDisclosure` 触发按钮正是如此——`UiStates` 探针的 `ua.light/dark` 断言当场抓到（"更多影片信息" 按钮 `border: 2px outset`）。
3. **无效态下拉无 hover 反馈**：`UiSelect` 的 `invalid` 分支只有 `border-danger → hover:border-danger/80`，色差小到探针判 `state.*.hover.select-invalid — no visible change`。已补 `bg-danger-soft/30 → /50`，无效态同时有底色与描边两级指示。
4. **探针自身缺陷**：`ui-surfaces.mjs:324` 在 Node 侧引用浏览器全局 `Node.DOCUMENT_POSITION_FOLLOWING` ⇒ `ReferenceError`，整支探针从未跑完。改为常量 `4`（并留注释）。

## 3. 下拉（UiSelect）视觉整改

| 项           | 之前                                    | 现在                                                          |
| ------------ | --------------------------------------- | ------------------------------------------------------------- |
| 弹层最小宽度 | = 触发器宽度（窄筛选药丸 → 143px 窄签） | `max(触发器宽, 200px)` 并按内容放宽，上限 360/视口            |
| 行高         | 32px                                    | **36px**（与控件同高，点按更稳）                              |
| 行内边距     | `px-2.5` + 面板 `p-1`                   | `px-3 py-1.5` + 面板 `p-1.5` + 行间距 `gap-0.5`               |
| 选中态       | 仅加粗 + 对勾（颜色单指示）             | **底色 `bg-brand-soft` + 品牌色文字 + 加粗 + 对勾**（多指示） |
| 触发器打开态 | 无区别                                  | `border-brand`                                                |
| 弹层滚动     | `overflow-y-auto`                       | 追加 `overscroll-contain`                                     |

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

| 门禁                                                        | 结果                                           |
| ----------------------------------------------------------- | ---------------------------------------------- |
| `npm run type-check`（5 workspace）                         | ✅ exit 0                                      |
| `npm run build` / `dev:build`                               | ✅ exit 0（修复后首次通过）                    |
| `npm run test:unit`（全量）                                 | ✅ **3601 passed**                             |
| `npm run lint` / `any:check` / `naming:check` / `doc:check` | ✅                                             |
| `web:probes`（21 支）                                       | ✅ 除 2 条 console 502（本地未起 API，环境性） |
| options/popup e2e（x48/x125/x130/x131/popup-options）       | ✅ 28 passed                                   |
| `format:check`                                              | ✅（仅 CRLF 提示，不计违规）                   |
| `size:check`                                                | ✅ 全仓 PASS（detail/App.vue 已降至 591 行）   |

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

| 改动               | 文件                                  | 结果                                                                                                                                                                    |
| ------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UiBadge` 增色调档 | `packages/web-ui/src/badge/Badge.vue` | `tone: neutral/brand/**success**/**warning**/**danger**`（soft 底 + 同族墨色），导出 `BadgeTone`；几何仍 11px/pill                                                      |
| WebDAV 配置状态    | `WebDAVTab.vue`                       | `<Badge variant="success                                                                                                                                                | warning">`→`<UiBadge tone="success | warning" :dot="false">`，实测 11px、`warn-soft` 底、`warn-ink` 字 |
| 关联查询结果       | `LinkedTab.vue`                       | 平台标签 → `<UiBadge :dot="false">`；状态实底药丸 → `<UiBadge :status="...">`（状态色改由 `--ui-st-*` 圆点表达，与记录状态语义同源）；删除已无消费者的 `getStatusColor` |
| 旧组件删除         | `libraries/ui/badge/`                 | 删除（备份 `.um.agents/tmp/ui-adapters-removed-20261123/`）；`libraries/ui` 剩 5 个 app 复合件                                                                          |
| 守卫               | `options-webui-consumption.spec.ts`   | WebDAVTab 增 `mustNotImport '@/libraries/ui/badge'`；新增 LinkedTab 契约（`<UiBadge` / `:status=` / 不得有 `getStatusColor`）                                           |

> 语义修正（有意为之）：LinkedTab 旧 `getStatusColor` 把 1（想看）与 3（在看）都画成蓝色实底，与记录状态体系不一致；迁移后 1→wish（紫）、2→done（绿）、3→doing（蓝），由 `UiBadge` 的 `--ui-st-*` 圆点表达。

### 9.3 遗留

- `class-variance-authority` 依赖已无消费者（badge 是最后一个），可在下次提交批次一并移除（需 `npm install` 更新锁文件）。

## 10. 续轮（2026-11-23 晚）：空态 / 加载态 / 错误态统一

| 状态        | 之前                                                                                  | 现在                                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 空态        | 3 套写法：居中纯文字、虚线框、内联小行                                                | **`UiEmptyState`**（新增 `compact` 变体，卡内/折叠面板内 py-8）：PlatformPanel「暂无数据」、OverviewStatsPanel「无记录」、LinkedTab 两处（无关联 / 库中无记录）                                            |
| 加载态      | 手写 `animate-pulse` 块（概览 4+3 个、SyncTab 3 个）、spinner 行 ×2、popup 上脉冲数值 | **`UiSkeleton`**：概览 KPI/图表骨架 = `UiCard + UiSkeleton`、SyncTab fallback 一张卡、popup StatCard / 总记录数值位；查询中行统一为 `UiAlert tone="info"` + `#icon` spinner 槽（`UiAlert` 新增 icon 插槽） |
| 错误/结果态 | RatingTab 5 种自绘状态行（蓝调色板、dark: 双写、红色软底…）                           | **`UiAlert` 四态**：parse-ok→success、parse-err→error、querying→info(spinner)、viewed→success、found/notfound→info；删除 4 个已无消费者的图标导入与 `dark:` 双写                                           |
| 提示文字    | `text-ui-body`（14px）与字段 hint（12px）混用                                         | 同步页三处说明统一 `text-ui-small text-muted`                                                                                                                                                              |

守卫：`options-webui-consumption.spec.ts` 扩到 4 个新契约（RatingTab `<UiAlert`、LinkedTab `<UiAlert>/<UiEmptyState>`、PlatformPanel `<UiEmptyState>`、OverviewTab `<UiSkeleton>`）。

验证：`test:unit` 全量、SPA e2e 40（含 popup/options 全交互）、静态门禁全绿；截图 `state-empty-bottom.png`（无记录空态）、`badge-webdav.png`。

## 11. 续轮（2026-11-25）：legacy 注入层并入 iOS + web 首屏性能 + 响应式 composable 收口

### 11.1 基线收口（真红，非伪红）

- `global-styles-tokens.spec.ts` 暗面 accent pin 仍是 ADR-036 P2 前的 `#9ba8f0` → `#4a9eff`（真红）。
- `check-design-tokens.cjs` 在 ADR-036 P2 追加条目后未跑 oxfmt → `format:check` 恒红；LF 归一树跑 oxfmt 回写后 PASS。
- **ADR 编号撞车**：`ADR-035-spa-single-tailwind-entry-no-prefix` 与 `ADR-035-sehuatang-overlay-ios-design-language` 同号；按创建时间序把后者改为 **ADR-036**（8 文件 ~17 处引用同步），并清掉其重复粘贴的 P1 表与过时「P2 待裁决」段。

### 11.2 legacy light-DOM → iOS（ADR-037）

| 类别           | 旧                                                    | 新                                                                                                              | 结果                                                                  |
| -------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| primary 实底   | indigo `#4f6ef7→#3a55ec`（白 4.28:1 ✗）               | `#0066cc→#0057ad`（白 5.57/7.08）；dark `#0a6fdb`（4.87）                                                       | 全站按钮/NeoDB 默认钮/色花堂主按钮统一 systemBlue                     |
| 状态文字档     | green-700/red-700 等                                  | iOS `st-done`/`danger`（light 5.39/6.10、dark 8.61/6.03）                                                       | 填充族不动（C1 锁定）                                                 |
| doulist 模态   | 41 个 role pre-iOS 调色板（muted `#5d6a81` 4.17:1 ✗） | iOS Grouped 表面 + 三级文字 + 品牌 + 选中/已看绿；onAccent dark 改白                                            | 修 AA 缺陷；圆角 14→16、控件 8→10、字号 17/13.5/14.5/11.5→16/13/14/12 |
| 全站 toast     | indigo/旧 rgba 渐变、350ms 曲线                       | iOS 反馈实底（白墨 5.39/6.10/5.57/4.87）+ 240ms standard                                                        | —                                                                     |
| 色花堂 ☰ 菜单 | fluid `clamp()`、32px/8px（逃过 ADR-036 P1）          | 16/14px、30px 控件、10px 圆角                                                                                   | handler 层漏网补齐                                                    |
| 附带清理       | —                                                     | `COLOR_SURFACE_LIGHT` → `#f2f2f7`；删 3 枚 amber wish dead token；删未定义 `--umm-overlay-border-strong` 间接层 | —                                                                     |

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

| 类别                                          | 旧                                                                           | 新                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 状态 fill 四档（4 模块 + 两站点列表徽章共享） | `#4d5870` slate / `#b45309` amber / `#047857` green-700 / `#2563eb` blue-600 | `#69696e` / **`#8944ab`（wish 紫，ADR-036）** / `#1b7a3d` / `#0066cc`；白墨 5.46/6.04/5.39/5.57  |
| 深色宿主卡徽章/非激活文字                     | 直接用 fill 档 → 深卡仅 **2.4–3.5:1**（AA 缺陷）                             | 新增 `STATUS_TEXT_COLORS_DARK = #98989d/#bf8be0/#4cd07d/#64b5ff`；深卡 4.88–7.09、浅卡 5.39–6.04 |
| 几何/排版/动效                                | FAB 圆角 14、badge 9/10px、按钮圆角 8、过渡 0.25/0.2/0.15s                   | FAB **12**、badge **8/11px**、按钮 **10**、过渡 **240/180/120ms + iOS 曲线**                     |
| 列表徽章字体                                  | Microsoft YaHei / Roboto 硬编码                                              | **`inherit`**（L3 注入纪律）                                                                     |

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

| 项                 | 结果                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 首屏静态入口 JS    | **93.3 → 75.9 KiB gzip（−17.4 KiB，−18.7%）**；raw 273.9 → 218.8 KiB                                                                         |
| JS 全部 chunk 之和 | 112.0 → **94.6 KiB gzip / 277.4 KiB raw**（预算 120/400 未动）                                                                               |
| 接线               | 23 个 SFC/TS 只改 import 路径；`main.ts` 去掉 createI18n 插件、挂载前 `setLocale(...)`；词典三语文件零改动                                   |
| 测试               | `web-locales.spec` 改为「用本项目运行时测词典」+3 例运行时语义（11 passed）；bite：删英语复数选择 → count=2 红                               |
| 全量验证           | `web:e2e` **148 passed**、`web:probes` **21/21 / 1045 断言**、`test:unit` **3649 passed / 0 failed**、13 项静态门禁 ALL PASS、`build` exit 0 |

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

| 用例           | 守什么                                                                                                    | 实测/证据                                 |
| -------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 电影墙启动     | `PerformanceObserver` 采 FCP/LCP/CLS；LCP 必须存在且 ≤2.5s、CLS ≤0.10                                     | FCP=LCP≈80ms、CLS=0.000（阈值含无头余量） |
| 测量自证       | 注入 120px 位移 → CLS 必须增加（防 observer 静默失效的假绿）                                              | 自证通过                                  |
| 海报优先级契约 | 首屏 4 张 `eager+fetchpriority=high+decoding=async`、其余 `lazy+async`、`index≥12` 才 `mv-card--deferred` | 16 张卡（内联 1x1 GIF）逐张断言           |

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

| 项           | 结果                                                                                                                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 状态机所有权 | 解析/自动识别/防抖/在途守卫/结果·已查·加载三态/失败清空 → composable；页签只保留页面特有查询（单条 vs linkedIds 批量）与失败 toast                                                                                                         |
| fail-closed  | `query` 只收到 parse 成功的 target；无效输入不查库、不进入「已查无记录」空态                                                                                                                                                               |
| 测试升级     | 新 spec 9 例（bite：删错误 reset → 2 红）；`options-query-feedback` / `options-tabs-parse` 源码锁迁移为「委托 + 唯一实现」；`x95` 新增 **LinkedTab 首个点击级 e2e** 2 例（空库落「库中无记录」；真实 DB_PUT + linkedIds 的 bulk 关联读取） |
| 终态         | `type-check` 0；定向单测 15 + 43；`x95` **11 passed（17.6s）**；`test:unit` **3664 passed / 0 failed**；13 项静态门禁 ALL PASS；`build` 0                                                                                                  |

**未提交未推送。**

## 17. 续轮（2026-11-25，轮 7）：legacy 暗面并入 iOS Grouped（ADR-044）

收口 ADR-037 D8 的最后一个设计例外，同时不修订已 Accepted 的 ADR-036 P2 记录：

| 项                | 做法                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| legacy 注入层暗面 | raised `#1f2531→#28282b`（新增 static `ios-surface-2-dark`）、hover `→#3a3a3c`（vibrancy-2）、secondary `→#c7c7cc`（新增 static `ios-ink-soft-dark`）、muted `→#8e8e93`（新增 static `ios-muted-dark`）；page 档 `#1c1c1e` 不动 |
| 色花堂兼容        | `uslVarsForHost()` 末尾追加 `:host(.umm-theme--dark)` compat 覆盖，逐值还原 ADR-036 P2 的 4 个 Vibrancy 值（同选择器后出现⇒层叠胜出）；观感零回退                                                                               |
| 守卫              | ds:check 对比度 **80→84 对**；global-styles-tokens 暗面 pin；sehuatang-styles 新断言（顺序+逐值）；imdb 浏览器级探针改量新值；bite 双证（muted 回退→ds 1 红；compat 漂移→sehuatang spec 红）                                    |
| 终态              | ds:check 84 对全绿；定向单测 64；e2e imdb+sehuatang **6 passed（9.2s）**；`test:unit` **3665 passed / 0 failed**；13 项静态门禁 ALL PASS；`build` 0                                                                             |

**未提交未推送。**

## 18. 续轮（2026-11-25，轮 8）：UiTooltip 原语（ADR-045，组件库具名缺口收口）

按 modern-web-guidance `interest-triggered-tooltips` 的降级路径实现（`popover="hint"`/`interestfor` 需 Chrome 149，
基线 119；Anchor Positioning 亦超基线 → JS 定位）：

| 项     | 结果                                                                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 机制   | `popover="manual"` 进 top-layer（不被抽屉/滚动容器裁切）+ 自管 hover/focus/Escape；上下翻转、水平夹取、scroll/resize 重定位                                                     |
| a11y   | 触发器须已有可访问名；默认不挂 aria-describedby（重复名字不重复播报），`describedby` 用于额外信息；Escape 不移动焦点；指针可移入气泡（WCAG 1.4.13）                             |
| 视觉   | 全走既有令牌：`bg-ink`/`text-page` 反相（15.25/21:1）、`rounded-popover`、`text-ui-small`、`shadow-popover`                                                                     |
| 消费方 | MovieDetail 图标关闭、MediaHeader 快捷键提示（describedby）、ShortcutsHelp `?`；Gallery 两模式示例                                                                              |
| 守卫   | 新探针 `ui-tooltip.mjs` **25 断言**；计数四源 21→**22 探针 / 1045→1070 断言**；ui-states meta 原语 31→**32**；bite 双证（删 Escape keydown → 超时红；删 describedby → aria 红） |
| 终态   | `web:probes` **22/22（228s）**；`web:e2e` **151 passed（8.2m）**；`test:unit` **3665 passed / 0 failed**；13 项静态门禁 ALL PASS；`build` 0                                     |

**未提交未推送。**

## 19. 续轮（2026-12-01，轮 11）：密度档守卫 + 浮层焦点兜底（ADR-046 / ADR-047）

继承 2026-11-30→12-01 的「大屏密度 / 中间宽度 / 抽屉动效」波次（36 文件未提交，先前无 ADR），先验证再补齐治理：

| 项                   | 结果                                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 继承波次验证         | type-check + 14 门禁全绿；`web:build` + `web-ui-density` + `web-ui-motion-app` 通过                                                                                                                                                                                  |
| ADR-046 D1           | `ds:check` 新增**密度档完备性**：theme.css 三档（1920/2560/3200）必须定义与基准同一组 11 个缩放角色（9 字号 + `control-sm/md`）                                                                                                                                      |
| ADR-046 D2           | `ds:check` 新增 **web 排版令牌化**：`apps/web` 的 `font-size` 只能 `var(--ui-font-size-*)`（基线 52 声明 / 3 文件 / 0 违规）；修 `.topbar h1` 的 `18px` 越档字面量，并删除 `movies.css` 里重复的 `font-size`（宽壳特异性 0,2,1 压掉 ≤720 覆盖，手机档品牌实为 20px） |
| ADR-046 守卫自检     | `ds --self-test` 4 → **9 例**（含「漏抄角色」「整档缺失」「空语料」三象限）；`gates:self-test` 10/10                                                                                                                                                                 |
| ADR-047              | 删行后焦点掉 body 的确定性缺陷：兜底两条分支都启动 + `shouldFocus`「本轮不动作但继续等」+ focusin 取消 + 连续 25 帧阈值；阈值实测 3 帧红 / 15 帧红 / 25 帧绿                                                                                                         |
| 同轮收口的三处继承红 | `movies.css` `rgb()` → 新令牌 `--ui-shadow-bar-up`；`ui-overlay` 探针等抽屉入场动画结束再断言几何；`restore.spec` 子进程 stderr 过滤 FORCE_COLOR/NO_COLOR 噪声                                                                                                       |
| 终态                 | `test:unit` **3707 passed**；14 项静态门禁 ALL PASS；`build` 0；`web:e2e` **156 passed（8.0m）**；`web:probes` **22/22（219.6s）**                                                                                                                                   |

**未提交未推送。**

## 20. 续轮（2026-12-01，轮 12）：原语排版令牌化 + 死依赖清理（ADR-048）

| 项   | 结果                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 缺口 | ADR-046 的字号守卫只扫 `.css`；Vue 模板里的 `text-[15px]`/`text-[17px]`（Rating 星形）完全不可见，且探针把这个越档值钉成断言           |
| D1   | 星形改角色工具类：sm → `text-ui-body`(14) / md → `text-ui-title`(16)，差值仍 2px；两级随密度档缩放                                     |
| D2   | 新守卫 `checkVueTypography`：52 个 SFC，禁止 `text-[<n>px\|rem]`，只守字号不碰几何；自检 9→**11 例**；bite 红 2 处                     |
| 探针 | `ui-rating` 38 → **40** 断言（角色解析值 + 基准 px 两段式）；计数四源 1070 → **1072**                                                  |
| D3   | 实测澄清：抽屉/大海报密度档**已实现**（应用层 `movies.css`，4K = 800 / 192），新增 density spec 断言锁定                               |
| D4   | `apps/web` 去掉未使用 `vue-i18n`；锁一致性 `up to date`；体积预算与产物不变                                                            |
| 终态 | `test:unit` **3707 passed**；14 门禁 ALL PASS；`build`/`web:build` 0；`web:e2e` **156 passed（8.4m）**；`web:probes` **22/22（217s）** |

**未提交未推送。**

## 21. 续轮（2026-12-01，轮 13）：composable 消费方守卫（ADR-049）

ADR-039 的「共享层 ≥2 消费方」此前只有文档、没有门禁。本轮把它做成 `arch:check` 的 H 段，并修掉实测出的唯一违规：

| 项           | 结果                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| 实测         | 9 个共享层 composable 合规；`feature/composables/use-debounced-query.ts` 只有 1 个非测试消费者（测试直连掩盖了它） |
| 判据         | 共享层（web-ui composables / feature-composables / scenario 各级 shared-composables，共 10 个）：非测试导入方 ≥2   |
| 允许单消费者 | 应用/页面本地（`apps/web/src/movies/use-*.ts` 4 个）—— MoviesView.vue 592 行 / 上限 600，属尺寸泄压阀              |
| 修复         | `use-debounced-query.ts` 下沉到 `entrypoints/options/`（同目录相对导入），行为逐字未变                             |
| bite         | 放回共享层 → `消费方不足（1）` 红；新建零消费方 → `（0）` 红；删除后 PASS                                          |
| 终态         | `test:unit` **3707 passed**；14 门禁 ALL PASS；`build` 0；扩展 options e2e **11 passed（19.3s）**                  |

**未提交未推送。**

## 22. 续轮（2026-12-01，轮 14）：扩展 e2e 全量巡检 + 形状契约重写（ADR-050）

第一次把扩展 e2e **全量**（74 specs / 317 用例）跑通，发现「其余 16 道门禁全绿」掩盖了 6 条确定性长红：

| 项       | 结果                                                                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首轮全量 | 310 passed / **7 failed**（6 确定性 + 1 抖动）                                                                                                           |
| 根因     | overlay 可点元素已改真 `<a href target=_blank rel=noopener>`（a11y），用例仍在锁 `div`/`span` + `role=button`/`tabindex`                                 |
| 修复     | 按更强契约重写：`href == 宿主链接` + `target`/`rel`、惰性项「无 href 且是 DIV」、`.umm-poster > a`、`.umm-section-link a`（subject 作用域/去重断言保留） |
| 抖动     | `x100` 单帧快照 → `expect.poll` **收敛**断言（持续不一致仍超时红）                                                                                       |
| CI       | 冒烟 1 → 4 条（x115 + x44/x65/x94），本地复演 **11 passed / 23.2s**                                                                                      |
| 耦合守卫 | ADR-047 的「兜底阈值 ↔ 动效时长」变为可执行断言（bite：120→200ms 立即红）                                                                                |
| 终态     | **扩展 e2e 全量 317 passed / 0 failed（8.9m）**；`test:unit` 3707 passed；14 门禁 ALL PASS；`build` 0                                                    |

**未提交未推送。**

## 23. 续轮（2026-12-01，轮 15）：注入界面交互语义门禁 + e2e 全量纪律（ADR-051）

| 项       | 结果                                                                                                                                                       |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 新门禁   | `arch:check` **E3**：注入界面 `<div>/<span>` 挂 click 必须同时有 `role` + `tabindex`（或改 a/button）；属性区按起始标签扫（引号内 `>` 不截断）             |
| 基线     | 298 个注入界面文件，裸挂 click = **0**（严格棘轮，无豁免）                                                                                                 |
| bite     | `<div @click>` → 红（带 file:line）；加 `role="button" tabindex="0"` → 绿                                                                                  |
| 文档     | AGENTS 写入扩展 e2e 现实（74 specs / 317 用例 / ≈9 分钟；CI 冒烟 4 条 / 23.2s）与纪律（形状/a11y 改动必须跑全量）                                          |
| 全量复跑 | type-check 0 / unit **3708** / 14 门禁 ALL PASS / build 0 / web:build 0 / **web:e2e 156** / **web:probes 22/22（1072 断言）**；上一轮扩展 e2e 全量 **317** |

**未提交未推送。**

## 24. 续轮（2026-12-01，轮 16）：探针 runner 可选并发（ADR-052）

| 项   | 结果                                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 动机 | 22 探针串行墙钟 ≈230s；CI UI Probes job 按 5 min 排；ui-states 单条 ≈47s                                                                                 |
| 实现 | `UMM_PROBE_JOBS` / `--jobs N`（默认 1）；>1 用**异步 spawn + 有界 worker 池**，失败才回放捕获输出；重试/`PASS*`/`PROBES_SUMMARY` 语义不变（新增 `jobs`） |
| 坑   | 首版用 `spawnSync` → 假并发（totalMs 与墙钟都不变）；根脚本缺尾随 `--` → 参数被 npm 吃掉                                                                 |
| 实测 | jobs=1：墙钟 220.5s、22/22、0 重试；jobs=3：墙钟 **86.5 / 86.9 / 86.5s**、22/22、**0 重试**；探针内部合计 216–219s 不变                                  |
| CI   | UI Probes 设 `UMM_PROBE_JOBS: '3'`，注释写明依据与调低判据（Step Summary 的 `retried`）                                                                  |
| 文档 | QUALITY 新增「并发度」小节（实测表 + 风险）                                                                                                              |

**未提交未推送。**

## 25. 续轮（2026-12-01，轮 17）：CI 拆分与 Web E2E 分片（ADR-053）

| 项       | 结果                                                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------- |
| 原状     | `unit-tests` 单 job：单测(1.4m) → web:e2e(7.9m) → build → 扩展冒烟(23s)，墙钟 ≈10min，失败难分辨层次                       |
| 现状     | `unit-tests` / **`web-e2e`（矩阵 2 分片）** / **`extension-e2e-smoke`** 三 job，均在 typecheck 后并行                      |
| 手段     | 分片而非提 workers（apps/web e2e 的 `workers:1` 是用例契约：每例自起 server+preview+临时库）                               |
| 实测     | shard 1/2 = 85 passed/3.7m；shard 2/2 = 71 passed/4.5m（合计 156 = 串行全量）；CI 同形态 `-- --shard=2/2` = 71 passed/4.4m |
| 其它复演 | 扩展冒烟 11 passed/23.2s；`UMM_PROBE_JOBS=3` probes 22/22/86.5s；YAML 解析出 7 个 job                                      |
| 终态     | type-check 0 / unit **3708 passed** / 14 门禁 ALL PASS / build 0 / web:build 0                                             |

**未提交未推送。**

## 26. 续轮（2026-12-01，轮 18）：SPA 流式字号清零 + 文档纠偏（ADR-054）

| 项         | 结果                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 缺口       | 唯一漏网面：扩展 SPA `libraries/styles/style.css` 仍有 7 组 clamp 流式令牌 + 7 个 `.umm-font-*` 工具类（douban/legacy/web 早已固定刻度）    |
| 死代码确认 | 全仓 `class="…umm-font-…"` 0；21 个令牌外部引用 0；无动态拼接 → 纯死代码                                                                    |
| 清删       | 21 个 `--umm-font-*-{size,weight,line-height}` + 7 个 `.umm-font-*` 工具类；字号统一 `text-ui-*`                                            |
| 新门禁     | `ds:check` §5 `checkSpaFluidTypography`：libraries/styles 禁 clamp/vw 字号、禁旧工具类与 `-size` 令牌（零基线；自检 11→14 例；bite 已验证） |
| 文档       | `DESIGN_GUIDE.md` §3 重写（130→70 行，原为反向指导）：9 角色 × 4 档表 + 浮层固定档 + clamp 允许/禁止矩阵                                    |
| 收益       | `style.css` −408 B；**SPA CSS 产物 88,039 → 86,170 B（−1,869 B / −2.1%）**                                                                  |
| 验证       | ds self-test 14 / gates:self-test 10 / SPA e2e **21 passed** / type-check 0 / build 0                                                       |

**未提交未推送。**

## 27. 续轮（2026-12-01，轮 19）：活文档路径守卫（ADR-055）

| 项       | 结果                                                                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 缺口     | `doc:check` 刻意跳过 `docs/`（ADR 属历史记录合理），把**活文档**一起漏掉                                                                                                                                     |
| 实测     | DESIGN_GUIDE 13 处死指针（monorepo 迁移前 `src/content/...`、`scripts/...`、`tests/...`）；architecture + web-ui README 各 1 处指向已并入 `webui-bridge.css` 的 `webui.css`                                  |
| 新守卫   | `doc:check` 增 `LIVING_DOCS`（AGENTS / DESIGN_GUIDE / local-stack-guide / docs/architecture/* / web-ui README+QUALITY），多基准解析（仓库根 / app 根 / 包根 / 文档目录），ADR 与审计仍豁免；自检 6→**10 例** |
| 顺带修正 | DESIGN_GUIDE §2「33 组角色对」→ **84 组**（实测）；§10 组件重复实现审计标注为**历史快照**                                                                                                                    |
| bite     | 写回 `src/content/douban/css-composer.ts` → `doc:check FAILED`（活文档 1/83），修复后 OK（124 源码 + 84 活文档指针）                                                                                         |

**未提交未推送。**

## 28. 续轮（2026-12-01，轮 20）：活文档类名存在性守卫（ADR-056）

| 项     | 结果                                                                                                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 缺口   | ADR-055 只查路径；文档**点名的类名**同样会漂                                                                                                                                     |
| 抓到   | `.umm-search-badge`（从未存在，实为 `.umm-status-chip` / `badge-styles.ts`）；`.umm-recommendation-*`（实为 `.umm-rec-*`）；AGENTS `libraries/ui`「6 个目录」（实为 5 + 2 文件） |
| 新守卫 | `doc:check` 增 `collectLivingDocClasses`：活文档 `` `.umm-xxx` `` 必须在 extension/web/web-ui 源码中出现；零基线，自检 10→**12 例**                                              |
| 取向   | 只改文档不改代码（代码是统一后的正确实现，文档是历史残留）                                                                                                                       |
| 验证   | doc:check **124 + 85 指针 + 37 类名**全通过；bite 红/绿双证；gates:self-test 10/10；type-check 0 / unit 3708 / 18 门禁 / build 0                                                 |

**未提交未推送。**

## 29. 续轮（2026-12-01，轮 21）：App.vue 记录查询状态机抽取（ADR-057）

| 项       | 结果                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 动机     | `App.vue` 598 行贴门禁；「筛选+分页+取数」~150 行内聚且承载全部竞态逻辑，此前只有 e2e 覆盖                                     |
| 抽取     | `apps/web/src/use-records-query.ts`（依赖注入；`onScopeDispose` 清防抖；导出 `RECORDS_PAGE_SIZE`）；模板零改动                 |
| 体积     | `App.vue` **598 → 502 行（−96）**                                                                                              |
| 新单测   | `tests/unit/web/web-records-query.spec.ts` **7 例**（慢旧响应丢弃 / 偏移越界回退 / 整页边界 / unavailable / hasFilter / 防抖） |
| bite     | 删 `ticket.isCurrent()` 检查 → 竞态例红（1 failed / 6 passed）                                                                 |
| e2e      | 记录相关 **31 passed**；全量 **156 passed（8.2m）**                                                                            |
| 抖动修复 | webkit「Escape 后抽屉消失」默认 5s 超时 → 放宽到 10s（判据不变，注释写明依据），改后单跑 4 passed                              |
| 门禁     | type-check 0 / unit 3708 / 18 门禁 / build 0 / web:build 0                                                                     |

**未提交未推送。**

## 30. 续轮（2026-12-01，轮 22）：详情抽屉编辑会话抽取（ADR-058）

| 项       | 结果                                                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 动机     | `MovieDetail.vue` 599 行贴门禁；「编辑会话」~175 行是唯一出过静默丢数据 bug 的区域，此前只有 e2e                                                                                     |
| 抽取     | `apps/web/src/movies/use-movie-edit-session.ts`（依赖注入 + `getEntry` 取值函数 + 具名 `requestSave` 结果）；焦点策略留组件                                                          |
| 体积     | `MovieDetail.vue` **599 → 462 行（−137）**，模板零改动                                                                                                                               |
| 新单测   | **10 例**（含「父级推进版本 → expectedVersion 用最新」回归）                                                                                                                         |
| bite     | 关闸门失效 → 1 failed/8 passed；改回按值捕获 → 版本推进例红（其余 9 绿）                                                                                                             |
| 真实踩坑 | ①按值捕获 entry → 409（e2e `web-media-kinds` 红）；②e2e 消费 `dist/`，不 `web:build` 会得到「基线也红」的假结论；③`attachBeforeUnload` 在部分 window 桩上 TypeError（全量红/单跑绿） |
| 终态     | type-check 0 / unit **3725 passed** / 19 步门禁全绿 / build 0 / **web:e2e 156 passed（10.6m）**                                                                                      |

**未提交未推送。**

## 31. 续轮（2026-12-01，轮 23）：电影墙库装载抽取（ADR-059）

| 项     | 结果                                                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 动机   | `MoviesView.vue` 593 行贴门禁；只剩「库数据装载」内联（~90 行），是三条历史 bug 现场                                             |
| 抽取   | `apps/web/src/movies/use-media-library.ts`（entries/total/stats/marks/loading + 5 动作；`setLoadedHook` 打破与筛选器的循环依赖） |
| 体积   | `MoviesView.vue` **593 → 525 行（−68）**                                                                                         |
| 新单测 | **10 例**；bite 双证（append 简单拼接 → 红；删 ticket 检查 → 红）                                                                |
| e2e    | wall 相关 **36 passed（85.8s）**；全量 **web:e2e 156 passed**                                                                    |
| 纪律   | AGENTS 新增「web e2e 跑构建产物，改完必须 web:build」                                                                            |
| 终态   | type-check 0（修 spec 的 MediaFilters 字面量）/ unit 3735 / 18 门禁 / build 0                                                    |

**未提交未推送。**

## 32. 续轮（2026-12-01，轮 24）：SPA shadcn 动画层删除（ADR-060）

| 项     | 结果                                                                                                      |
| ------ | --------------------------------------------------------------------------------------------------------- |
| 动机   | 死 CSS 扫描器实测：movies.css / box-shadow 字面量 0 命中，但 SPA `style.css` 仍留整套 shadcn 动效层       |
| 清删   | 16 条工具类 + 7 个 `--animate-*` + 7 个 keyframes（含 `umm-enter/exit`、`--tw-enter/exit-*`），全部零引用 |
| 新守卫 | `ds:check` `checkSpaLegacyAnimationUtilities`（6 组模式，剥注释后匹配），自检 14→17；bite 已验证          |
| 收益   | `style.css` 21,518→**19,569 B**；**SPA CSS 产物 88,135→84,646 B（−3,489 B / −4.0%）**                     |
| 踩坑   | 注释里 `.fade-in-*/…` 的 `*/` 提前闭合 → 守卫误报 + Tailwind `@theme` 构建失败（第二次踩同一坑）          |
| 验证   | SPA e2e（6 spec）**25 passed**；unit 3735；18 门禁 + gates:self-test + build 全绿                         |

**未提交未推送。**

## 33. 续轮（2026-12-01，轮 25）：旧式 rgba() 全量转换（ADR-061）

| 项       | 结果                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------- |
| 缺口     | 注入层 + SPA 共 **260 处**四参 `rgba()`（43 文件），与令牌层/`apps/web` 的 `rgb(r g b / a)` 分叉                       |
| 转换     | 只匹配字面量：`rgba(r,g,b,a)` → `rgb(r g b / a)`（alpha 归一）；不动数值、不碰 `var()`、注释保留                       |
| 新守卫   | `ds:check` `checkLegacyRgba`（340 文件扫描，先剥注释），自检 17→19；bite 点名 `albums.css`                             |
| 验证     | 计算值探针 `x133/x134` + 形状 `x44/x65/x94/x105/x100` → **16 passed**                                                  |
| 全量     | 扩展 e2e **315 passed / 2 failed（15.2m）**：x35 亚像素 2.497px、x91 跨过 800ms 窗口 → 均按先例加固，加固后 3 连跑全绿 |
| 连带修复 | `sehuatang-styles.spec` 的「防死声明」改用同一归一化器，并剪掉转换后永不匹配的 3 条斜杠/百分比族                       |
| 终态     | unit 全绿 / type-check 0 / ds:check + gates:self-test + build 全绿                                                     |

**未提交未推送。**

## 34. 续轮（2026-12-01，轮 26）：App.vue 拆壳（ADR-062）

| 项     | 结果                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| 动机   | 记录视图的**逻辑**已抽空，但 `App.vue` 还留着它约 160 行模板 + 配套状态，一个文件扮演外壳与记录视图           |
| 拆分   | `records/RecordsView.vue`（351 行，自带 useRecordsQuery/库列表/导出/详情浮层/`/` 快捷键）；`/health` 收归外壳 |
| 数据层 | `records-view.ts` 新增 `createRecordsData`（无 health），`createRecordsViewData` 改为薄壳保留既有单测         |
| 体积   | `App.vue` **502 → 180 行（−322）**                                                                            |
| 回归   | `web-i18n-usage` 抓到 `error.unreachable` 死键 → 改为把 `healthError` 传入记录视图横幅（`@retry` 回外壳）     |
| 验证   | 记录相关 e2e **37 passed（2.4m）**；全量 **web:e2e 156 passed**；unit / 18 门禁 / build 全绿                  |

**未提交未推送。**

## 35. 续轮（2026-12-01，轮 27）：浮层阴影令牌化（ADR-063）

| 项   | 结果                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------- |
| 缺口 | 浮层阴影 95 处字面量/56 种值；4 组 light/dark 对 37 处 + 17 条 dark 覆盖规则，19 个页面各写一遍 |
| 令牌 | `--umm-shadow-{card,card-hover,tile,tile-hover}`（light+dark，颜色由 Tier-1 `color-mix` 派生）  |
| 改动 | light 替换 **20 处**；dark 覆盖规则删 **17 条**；字面量 95 → **51**                             |
| 棘轮 | `overlay-shadow-baseline.json`（51，逐颜色字面量计数，混写也计入）；自检 19→21；bite 已验证     |
| 验证 | 计算值探针 **16 passed（33.2s）**；unit 3734；18 门禁 + gates:self-test + build 全绿            |

**未提交未推送。**

## 36. 续轮（2026-12-01，轮 28）：过渡时长令牌化（ADR-064）

| 项     | 结果                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------ |
| 缺口   | 316 个时长字面量（0.15/0.2/0.25/0.3s）散在 46 文件，无单一事实源                                 |
| 令牌   | `--umm-dur-{fast,base,slow,slower}`=150/200/250/300ms，**三层各定义一次**（浮层/legacy/SPA）     |
| 替换   | 316 处（只动 `transition*`，数值完全相等）                                                       |
| 豁免   | ds:check 的 light/dark 成对守卫扩 `THEME_INVARIANT_UMM`（时长与主题无关）                        |
| 棘轮   | `overlay-duration-baseline.json`（70，逐字面量计数含混写）；自检 21→23；bite 已验证              |
| 连带修 | `global-styles-tokens.spec` 由「钉 0.3s 字面量」改为「钉 var(--umm-dur-slower)」                 |
| 验证   | 浮层+SPA+sehuatang e2e **31 passed（64.2s）**；unit 3734；18 门禁 + gates:self-test + build 全绿 |

**未提交未推送。**

## 37. 续轮（2026-12-01，轮 29）：缓动曲线令牌化（ADR-065）

| 项   | 结果                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------ |
| 缺口 | 48 处自造 cubic-bezier（11 种曲线），含 `0.34,1.2/1.3/1.56` 手滑三连                             |
| 令牌 | `--umm-ease-{standard(=ease),emphasized,out-soft,spring}`，三层各定义                            |
| 取舍 | `ease` 关键字（284 处）不强制改写；只有自定义曲线必须走令牌                                      |
| 替换 | 29 处（13 文件）；残留 22（基线 22）                                                             |
| 棘轮 | `overlay-easing-baseline.json`；自检 23→25；bite 已验证                                          |
| 踩坑 | 模板字符串里插反引号注释 → 截断 `THEME_VARS`（type-check/build/lint/format 同时红），已修        |
| 验证 | 浮层+SPA+sehuatang e2e **31 passed（57.5s）**；unit 3735；18 门禁 + gates:self-test + build 全绿 |

**未提交未推送。**

## 38. 续轮（2026-12-01，轮 30）：活文档事实源审计（ADR-066）+ 全量认证

| 项            | 结果                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 缺口          | 代码块内的路径/计数逃过守卫：DESIGN_GUIDE §1 腐化 6 处（含已被禁的 `umm:` 前缀说明）、§7.3 的 `cva` 示例、QUALITY「26 个原语」（实际 32） |
| 新守卫        | `doc:check` 代码块路径（8 处，时间线日志豁免）+ `Ui*` 组件名存在性（100 处），自检 13→15                                                  |
| bite          | 代码块死路径 → `DESIGN_GUIDE.md:667 (code block) → src/utils/cn.ts`；`UiNopeButton` → `web-ui 未导出`                                     |
| 文档校正      | §1 架构图/场景表/文件树重写；§7.2/§9.2 路径；§7.3 cva → UiBadge 双用法；QUALITY 26→32                                                     |
| 认证·探针     | **22/22**，wall **85.6s**（runner 214.9s 是各探针之和）                                                                                   |
| 认证·Web e2e  | **156 passed（9.0m）**                                                                                                                    |
| 认证·扩展 e2e | **317 passed（11.2m）** ← 第 25 轮加固后首次全量全绿                                                                                      |
| 认证·其余     | unit 3735、type-check 0、18 门禁 + gates:self-test + build 全绿                                                                           |

**未提交未推送。**

## 39. 续轮（2026-12-01，轮 31）：探针套件拆分 + `.mjs` 纳入尺寸守卫（ADR-067）

| 项       | 结果                                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 缺口     | `ui-states.mjs` 1500 行 / 47s；且 `.mjs` 不在 `size:check` 的 `SCAN_EXT` 里（4 个探针同样超限）                                             |
| 门禁     | `SCAN_EXT` 增 `.mjs`；4 个存量入 RATCHET（键形式 `../web/…`）                                                                               |
| 拆分     | `helpers/report`(34) + `helpers/lab`(439) + `ui-states`(**477**) + `ui-contrast-text`(68) + `ui-overlay-toast`(504) + `ui-exports-sync`(78) |
| 计数     | 探针 **22 → 25**；断言 **1072 → 1079**（重新逐探针求和）；`--jobs 3` 墙钟 **73.6s**；`ui-states` 47.6 → **37.5s**                           |
| 守卫升级 | `template-consistency.spec` 探针行数改为「文档表 == 磁盘探针文件集合」                                                                      |
| 踩坑     | 相对 URL 深一层 / 切片漏 `const installHelpers` / `check` 未导入 / 尾部残留 `failures`+`browser.close()` / 棘轮键形式 / 表格误命中守卫行    |
| 终态     | unit 全绿、type-check 0、18 门禁 + gates:self-test + build + probes **25/25** 全绿                                                          |

**未提交未推送。**

## 40. 续轮（2026-12-01，轮 32）：抽屉容器查询 + a11y 布局修复（ADR-068）

| 项        | 结果                                                                                                                               |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 缺口      | 季编辑行（只在抽屉里）用 `@media (max-width:480px)`：抽屉内容盒≈512px 与视口无关 → 1440px 下永不命中，6 列把按钮压成 50px          |
| 修法      | `.mv-drawer` 声明 `container-type/name`；季行断点改 `@container mv-drawer (max-width:540px)`；状态选择器 `min-width` 归零          |
| 新 e2e    | `web-drawer-container.spec.ts`（1440 下必须 4 轨 + 零溢出；320 全宽零溢出）；bite：改前实测 `64px 115px 88px 104px 50px 50px`      |
| a11y 回归 | 第一版按钮各占一行 → axe `target-size(serious)`「partially obscured 50px by 23px」；改为**并排铺满一行**（175×30、间距 8px）后合规 |
| 守卫连带  | `repo-invariants` 要求新 spec 登记 QUALITY（已补）；AGENTS 的 web e2e 计数 42→43 spec / 158 用例                                   |
| 验证      | **web:e2e 158 passed（9.6m）**、unit 3735、type-check 0、18 门禁 + gates:self-test + build 全绿                                    |

**未提交未推送。**

## 41. 续轮（2026-12-01，轮 33）：Popup 诚实状态（ADR-069）

| 项   | 结果                                                                                      |
| ---- | ----------------------------------------------------------------------------------------- |
| 缺口 | popup 只读 `dataReady`：取数失败 → 骨架屏无限转（无提示、无重试），属「谎报」             |
| 修法 | 纯函数 `resolveDashboardPhase`（error 优先 → loading → empty/ready）+ SFC 只做投影        |
| 交互 | 失败：`tone=error` 横幅 + 重试；空态：`tone=info` 仅提示（不给重试）                      |
| 单测 | `popup-dashboard-phase.spec` **8 例**（判定 6 + 附属 2）                                  |
| e2e  | 新增「成功路径无 role=alert」；**端到端 bite**：强制 store 抛错 → alert=1 → 红；还原 → 绿 |
| i18n | 复用 `common.dataLoadFailed` / `common.noData` / `common.retry`，不新增键                 |
| 终态 | unit 全绿、type-check 0、18 门禁 + gates:self-test + build 全绿                           |

**未提交未推送。**

## 42. 续轮（2026-12-01，轮 34）：容器查询守卫（ADR-070）

| 项        | 结果                                                                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 动机      | 轮 32 的修复只留下口头规则；口头规则会重犯                                                                                                         |
| 守卫      | `ds:check` 新规则：`@media (max-width…)` 内出现抽屉内组件前缀（`mv-season-`/`mv-episode-`/`tv-series-`）即失败，并给出 `@container mv-drawer` 写法 |
| 误报处置  | 第一版误收 `.mv-drawer` 自身（≤720px 全宽 = 容器自身尺寸，只能按视口）→ 移出清单并注释边界                                                         |
| 自检/bite | 自检 25→**27 例**；bite：改回 `@media` → 点名 `.mv-season-*`                                                                                       |
| 扫描计数  | `drawer-scoped breakpoints: 0 viewport @media in 6 max-width blocks`（计数用于识别 glob 漂移）                                                     |
| 终态      | unit 3743、type-check 0、18 门禁 + gates:self-test + build 全绿                                                                                    |

**未提交未推送。**

## 43. 续轮（2026-12-01，轮 35–37）：`ui-toast` 探针拆分（ADR-071）

| 项       | 结果                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------- |
| 动机     | `size:check` 基线里 4 个存量探针（ADR-067 登记）；本轮清最小的 `ui-toast`（622 行）                      |
| 拆分     | `helpers/toast-lab`(150) + `ui-toast`(**196**，提示本体合规) + `ui-toast-actions`(316，操作/暂停机制)    |
| 重新计数 | 探针 25→**26**；断言 1079→**1081**（含恢复被切丢的 `toast.max-export`）                                  |
| 坑       | 相对路径深一层 / `push`·`read` 漏导出 / 尾部残留 lab 变量 / 3 条 lint 未用变量；另：**切片漏断言但全绿** |
| 基线     | `size:check` 4 → **3 项**（`ui-surfaces` 859 / `ui-input` 724 / `ui-overlay` 680）                       |
| 验证     | 探针 **26/26**（串行 1081 / `--jobs 3` 全绿）、unit 3743、18 门禁 + build 全绿                           |

**未提交未推送。**

## 44. 续轮（2026-12-01，轮 38）：`ui-overlay` 拆分 + checklist 落地（ADR-072）

| 项       | 结果                                                                                                                    |
| -------- | ----------------------------------------------------------------------------------------------------------------------- |
| 前置动作 | 先写 `QUALITY.md`「拆探针 checklist」7 条，再按它拆（本轮 4 坑全部按条目定位）                                          |
| 拆分     | `helpers/overlay-lab`(241) + `ui-overlay`(**292**，Dialog/Drawer 主体) + `ui-overlay-nested`(167，嵌套 + ConfirmDialog) |
| 断言守恒 | 71 → 53+20 = **73**，增量恰为两处 `overlay.mount`，**无丢失**                                                           |
| 计数同步 | 探针 26→**27**、断言 1081→**1083**（README/QUALITY/AGENTS/ci.yml 四处）                                                 |
| 基线     | `size:check` 3 → **2 项**（剩 `ui-surfaces` 859 / `ui-input` 724）                                                      |
| 验证     | 探针 **27/27**（串行 1083 / `--jobs 3` 全绿）、unit 3743、18 门禁 + build 全绿                                          |

**未提交未推送。**

## 45. 续轮（2026-12-01，轮 39）：探针尺寸基线清零（ADR-073/074）

| 项            | 结果                                                                                   |
| ------------- | -------------------------------------------------------------------------------------- |
| 里程碑        | `size:check` 基线 **4 → 0**（ADR-026 需求 9 真实达成）                                 |
| `ui-input`    | lab 356 + 探针 377；断言守恒 72 → 72                                                   |
| `ui-surfaces` | lab 374 + 结构族 220 + 配色族 289；断言 72 → 16+58 = **74**（+2 mount）                |
| 计数          | 探针 27→**28**、断言 1083→**1085**（README/QUALITY/AGENTS/ci.yml 同步）                |
| 新坑          | 切片留下重复挂载断言 / `SHOTS` 两次漏导出 / **拆开后丢掉前序隐式等待**（指示器宽度 0） |
| 验证          | 探针 **28/28**（串行 1085 / `--jobs 3` 全绿）、unit 3743、18 门禁 + build 全绿         |

**未提交未推送。**

## 46. 续轮（2026-12-01，轮 40）：探针启动器 `startProbe()`（ADR-075）

| 项     | 结果                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------- |
| 动机   | 5 个 lab 各自复制 14 行启动代码；「路径深一层」坑因此重演三次                                      |
| 交付   | `helpers/start-probe.mjs`(78)：`startProbe()` + `PROBE_PATHS` + `finishProbe()`；5 个 lab 全部改用 |
| 规模   | lab 436→429 / 156→150 / 239→230 / 354→345 / 372→363                                                |
| 不变项 | 断言 **1085**、探针 **28**（纯搬移，零行为变化）                                                   |
| 边界   | 17 个自持 launch 的探针**不**迁移（新探针必须用 starter，老的改到哪迁到哪）                        |
| 验证   | 探针 28/28、unit 3743、18 门禁（size 基线 0）+ build 全绿                                          |

**未提交未推送。**

## 47. 续轮（2026-12-01，轮 41）：壳宽令牌 + 任意值守卫（ADR-076）

| 项     | 结果                                                                                      |
| ------ | ----------------------------------------------------------------------------------------- |
| 缺口   | Tailwind 任意值绕过设计系统：壳宽 8 处重复、`rounded-[8px]` 绕开圆角刻度、`min-h-[..px]`  |
| 令牌   | 新增 `--ui-shell-max` 四档（1920/2240/2560/2880，与 6xl/7xl/8xl 同源）                    |
| 归位   | `min-h-15` / `min-h-10` / `max-w-80` / `rounded-control`（唯一观感变化 8→10px）           |
| 守卫   | `ds:check` 任意值含裸 px/rem/em/hex/rgb 且无 `var(--` 即失败；自检 27→**29**；bite 已验证 |
| 连带修 | `THEME_INVARIANT` 登记 `shell-max`；死令牌扫描范围扩到扩展 SPA                            |
| 验证   | 裸任意值 **13→0**、unit 3743、扩展 e2e 17 passed、18 门禁 + build + web:build 全绿        |

**未提交未推送。**

## 48. 续轮（2026-12-01，轮 42）：令牌同值重复清零（ADR-077）

| 项   | 结果                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------- |
| 缺口 | `style.css` 18 处同值重复声明（breakpoint ×12、dark 块 ×6），不改计算值但破坏单一事实源                   |
| 修法 | 删除 `@layer base` 的 breakpoint 整块 + `.dark` 里 6 行同值声明；断点只留 `@theme` 一份                   |
| 守卫 | `ds:check` 新增同值重复检查（**不同值放行**）；自检 29→**31 例**；bite 已验证                             |
| 验证 | 括号平衡 32/32、unit 3743、扩展 e2e 17 passed、18 门禁 + build + web:build 全绿、SPA 产物 84,689 B 未回退 |
| 边界 | 规则暂只扫 `style.css`（其余 CSS 当前 0 违规），扩面需先确认无「合法的多档同值」                          |

**未提交未推送。**

## 49. 续轮（2026-12-01，轮 43）：同值重复守卫扩面（ADR-078）

| 项   | 结果                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------- |
| 缺口 | ADR-077 只扫 `style.css`；全部 54 个 CSS 还有 **22 处**同值重复（dark 块抄亮色值）                |
| 修法 | 删除深色块 21 处；`--ui-brand-solid-ink` 删除深色侧 + 登记 `THEME_INVARIANT` + 归位亮色 `:root`   |
| 守卫 | 范围扩到全部 CSS：`0 same-value duplicates (1158 declarations in 3 roots)`；bite 已验证           |
| 踩坑 | 用「包含 `:root[data-theme='dark']` 的行」当深色区起点 → 命中文件头注释、删错边；改精确选择器匹配 |
| 验证 | unit 3743、浮层 e2e **10 passed**、18 门禁 + gates:self-test + build + web:build 全绿             |

**未提交未推送。**

## 50. 续轮（2026-12-01，轮 44）：断言对账自动化（ADR-079）

| 项       | 结果                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 动机     | checklist 第 5 条「核对断言总数」三轮靠人工；ADR-071 正是此环节丢过一条断言                                                      |
| 交付     | 探针落 `test-results/probes/<probe>.json`；`run.mjs` 始终捕获输出解析 `"passes": N`；跑完读 QUALITY 表求和比对，不符**退出码 1** |
| 双咬验证 | 文档多记 → `1085/1086` 失败；删一条断言 → `1084/1085` 失败且 **28/28 全绿**（ADR-071 形态）                                      |
| 文档     | QUALITY checklist 第 5 条改「已自动化」；AGENTS 的 UI Probes 段同步                                                              |
| 验证     | 串行/并发均 `✓ 1085 == 1085（28 条探针）`；unit 3743；18 门禁 + build + web:build 全绿                                           |

**未提交未推送。**

## 51. 续轮（2026-12-01，轮 45）：密度阶梯运行时证明 + JS 断点禁令（ADR-080）

| 项   | 结果                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------- |
| 缺口 | 4 档密度阶梯与 `--ui-shell-max` 只有静态证据；令牌「声明了但没被消费」看不出来                                      |
| 交付 | `x136-options-density-ladder.spec.ts`（2 用例）：三档 token + computed max-width + computed font-size；320 窄屏哨兵 |
| bite | 第二档改 2000px → 精确失败于 `第二档（1920–2559） 的 --ui-shell-max`                                                |
| 守卫 | `ds:check` 禁 JS 侧断点判定（字面量比较 / `min                                                                      | max-width` 查询）；自检 31→**33**；两 bite 各命中 |
| 文档 | QUALITY 矩阵登记 X136；AGENTS 75 specs / 319 用例                                                                   |
| 验证 | X136 2 passed；unit 3743；探针 28/1085 对账；18 门禁 + build + web:build 全绿                                       |

**未提交未推送。**

## 52. 续轮（2026-12-01，轮 46）：Web 壳宽令牌化（ADR-081）

| 项   | 结果                                                                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------- |
| 缺口 | Web 两条宽度阶梯逐选择器写死（记录 4 处 / 电影 21 处）；`.shell--wide` 的三档被 `movies.css` 覆盖从未生效；无运行时证据 |
| 修法 | `--shell-max` 4 档 + `--mv-shell-max` 4 档，**28 处声明 → 8 处**，计算值零变化                                          |
| 证据 | `web-shell-density.spec.ts` 2 用例（记录四视口 + 电影 4K 容器 2320 且无溢出）                                           |
| bite | 记录 1560→1500、电影 2320→2000 均精确失败                                                                               |
| 踩坑 | 误判「1600px 是隐形硬上限」，改成 `none` 差点让 4K 海报墙铺满；用 `document.styleSheets` 枚举匹配规则定案               |
| 验证 | 新 spec 2 passed、web e2e 12 passed、unit 3743、探针 28/1085、18 门禁 + build + web:build 全绿；AGENTS **44/160**       |

**未提交未推送。**

## 53. 续轮（2026-12-01，轮 47）：注入层页宽阶梯（ADR-082）

| 项   | 结果                                                                                  |
| ---- | ------------------------------------------------------------------------------------- |
| 缺口 | 注入层 38 处三档断点只调网格列数、容器宽度写死（19 处），4K 上「档位上了、画布没上」  |
| 方案 | `--umm-page-scale`（1/1.13/1.27/1.4）+ 4 个 `calc()` 派生语义宽度；19 处字面量 → 令牌 |
| 比例 | 列数 +1 时画布 +13%（1200→1356/1524/1680），单卡宽度持平                              |
| 证据 | `x137`：三视口读 scale 与 computed max-width（1200/1356/1680）+ 无横向溢出            |
| bite | 3200 档 1.4→1.2 精确失败                                                              |
| 回归 | 注入层 e2e（x27b/x65/x101/x137）**20 passed**                                         |
| 验证 | unit 3743、探针 28/1085、18 门禁 + build 全绿；AGENTS **76/320**                      |

**未提交未推送。**

## 54. 续轮（2026-12-01，轮 48）：断点阶梯归位 + 守卫（ADR-083）

| 项   | 结果                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------- |
| 缺口 | 202 处 `@media` 里 6 处阶梯外断点（1440×4 / 1400×1 / 720×3 / 960×1），13 档名不副实且 `ds:check` 不管 |
| 归档 | 1440、1400 → 1536；720 → 767；960 → 1023（`N-1` 表达「小于某档」）                                    |
| 守卫 | `checkBreakpointLadder`：只扫 `@media`、允许 `阶梯值-1`、剥注释保行号；自检 33→**35**；bite 点名 1440 |
| 自证 | 守卫自身两个 bug 现场修掉（`match[2]` → `match[1]`、剥注释毁行号）                                    |
| 验证 | `0 off-ladder (202 queries)`；unit 3743；探针 28/1085；web e2e 4 passed；18 门禁 + build 全绿         |

**未提交未推送。**

## 55. 续轮（2026-12-01，轮 49）：内容脚本体积归因 + 棘轮（ADR-084）

| 项   | 结果                                                                                                                                                                    |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 缺口 | `douban-main.js` **1010.5 KiB** 注入每个豆瓣页面，此前无任何体积守卫                                                                                                    |
| 归因 | 摘一个页只省 3.6 KiB（页面不是主因）；产物无代码分割（`getURL`/`chunks/` 计数 0）；主因是 `css-map.ts` **49 个 `?raw` = 268 KB CSS** 全量进 bundle，每页实际只需 ~60 KB |
| 交付 | `npm run bundle:check`：8 入口基线（`BASELINE` 零余量、只可下调）；CI 接在 smoke job 的 build 之后                                                                      |
| bite | 源码加 40 KiB 被 tree-shake（不超）→ 证明读产物；产物追加 40 KB → 退出码 **1**、`+38.6 KiB`                                                                             |
| 未做 | 真正的搬迁（W A R + fetch + `composeCss` 转 async + 首帧时序）留下的四步依赖写进 ADR                                                                                    |
| 验证 | unit 3743；探针 28/1085 对账；18 门禁 + build + bundle:check + web:build 全绿                                                                                           |

**未提交未推送。**

## 56. 续轮（2026-12-01，轮 50）：CSS 搬出 bundle 的尝试与回退（ADR-085）

| 项         | 结果                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| 目标       | 把 `douban-main.js` 的 268 KB `?raw` CSS 搬成资源文件（按需 fetch）                                                      |
| 收益实测   | **1010.5 → 743.6 KiB（−26%）** —— 收益真实                                                                               |
| 失败点     | WXT 把 `?url` emit 成 `content-scripts/douban-main<N>.css`（产物内引用 0 处），`getURL` 无法解析；WAR 放行两种路径均无效 |
| 揭穿方式   | `x137` 读到 `--umm-page-scale: ""` —— 样式完全没进去；加载器吞掉了 fetch 异常                                            |
| 处理       | **整轮回退**（6 处改动全部还原）：x137 通过、体积回 1010.5 KiB、`bundle:check` 基线内                                    |
| 下一轮路线 | 构建期复制到 `public/douban-css/` + 固定路径 + WAR + **先加断言再替换**                                                  |
| 验证       | type-check / unit 3743 / 18 门禁 / build / bundle:check / 浮层 e2e 全绿                                                  |

**未提交未推送。**

## 57. 续轮（2026-12-01，轮 51）：注入层 CSS 迁出 bundle 落地（ADR-086）

| 项       | 结果                                                                                        |
| -------- | ------------------------------------------------------------------------------------------- |
| 成果     | `douban-main.js` **1010.5 → 735.9 KiB（−274.6 KiB / −27%）**；45 个 CSS 资源按页取          |
| 做法     | 构建后复制到 `dist/.../douban-css/` + `getURL('douban-css/x.css')` + WAR 仅限 5 个豆瓣 host |
| 语义     | `loadCssChunks → {chunks, missing}` + `onMissing`；缺口可观测（ADR-085 教训）               |
| 退役     | `css-map.ts` 删除，登记表变为 `CSS_CHUNK_NAMES` 纯数组                                      |
| 棘轮     | `bundle:check` 基线 1011 → **740 KiB**；新增 `douban-css ≥45` 断言                          |
| 门禁教学 | 首轮 5 道红全真：console（改 warnLog）/ cjk（改英文）/ orphan（写真实调用单测）/ format     |
| 验证     | unit **3747**（+4）、浮层 e2e **18 passed**、18 门禁 + build + bundle:check 全绿            |

**未提交未推送。**

## 58. 续轮（2026-12-01，轮 52）：Popup CTA 固定底栏（ADR-087）

| 项       | 结果                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 触发     | 轮 51 后按纪律跑**全量**扩展 e2e：319 passed / **1 failed**（`x126` popup CTA 不可见），单跑复现                                |
| 根因     | CTA 在滚动区末尾（画布固定 600×400）+ 滚动区缺 `min-h-0`（flex 撑高把底栏顶出）                                                 |
| 修法     | CTA 移出滚动区做常驻底栏；滚动区 `min-h-0 flex-1 overflow-y-auto`                                                               |
| 测试纠正 | 「320×320」「600×320」都是**不存在的窗口**（popup 画布写死 600×400）→ 改为真实场景下补结构性断言（CTA 不在滚动区 + 卡片区可滚） |
| 验证     | x126 **3 passed**；popup+options e2e **8 passed**；unit 3747；18 门禁 + build + bundle:check 全绿                               |

**未提交未推送。**

## 59. 续轮（2026-12-01，轮 53）：懒加载实测 + 全量 web e2e（ADR-088）

| 项           | 结果                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| 缺口         | ADR-086 的「每页只取 6–8 块」是读 preset 推断，从未测过；全量预取会让收益消失而全绿                                        |
| 交付         | `x137` 请求计数断言：详情页实取 **8 个**（其余 37 个未请求），上限 10 + 显式排除 `photos.css`                              |
| 坑           | `performance.getEntriesByType('resource')` 在 content script 的 extension fetch 上是**空的**；改用 `context.on('request')` |
| 全量 web e2e | ✅ **160 passed（9.3 min）** → 轮 41/46/48 的令牌化与断点归位无回归                                                        |
| 验证         | x137 1 passed；浮层 e2e 14 passed；unit 3747；18 门禁 + build + bundle:check 全绿                                          |

**未提交未推送。**

## 60. 续轮（2026-12-01，轮 54）：注入层样式就绪延迟（ADR-089）

| 项   | 结果                                                                                                |
| ---- | --------------------------------------------------------------------------------------------------- |
| 目标 | 给 ADR-086 的「晚 ~1 帧」风险量化                                                                   |
| 方法 | `x138` 测试侧时钟：首 chunk / 末 chunk / `style[data-umm-page-css]` 注入完成                        |
| 关键 | 真正衡量 CSS 成本的是**交付窗口**（末−首），不是距 goto 的绝对时间（大头是导航+启动）               |
| 实测 | 4 次交付窗口 **2 / 2 / 3 / 1 ms**；交付窗口 1–3ms 远低于一帧 16.7ms（246–368ms 是含导航的端到端值） |
| 阈值 | 首/末 ≤1500ms、窗口 ≤100ms、注入 ≤2500ms（留 CI 抖动余量）                                          |
| 文档 | QUALITY 登记 X138；AGENTS **77 specs / 321 用例 / ≈17 分钟**（按实测更正）                          |
| 验证 | x137+x138 2 passed；unit 3747；18 门禁 + build + bundle:check 全绿                                  |

**未提交未推送。**

## 61. 续轮（2026-12-02，轮 55）：umreview 全树审查（ADR-090）

| 项               | 结果                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 方法             | 5 组只读子代理（overlay CSS / 令牌 / Web / Popup·Options / 门禁文档）+ 父 agent 逐条回源                                                    |
| Critical（已修） | release/zip/dev 绕过 CSS 资源 → 构建前同步 publicDir；Chrome ZIP **107 条目/45 CSS**、Firefox **45 CSS**                                    |
| Critical（已修） | `bundle:check` 三处 fail-open → 入口缺失/逐名校验/registry 数量/空文件/WAR；3 条 bite 全红后恢复绿                                          |
| High（未修）     | CSS 缺块静默挂载；`webui-bridge` 无 layer 覆盖（暗色 on-color 1.78–3.05）；npm audit 6 high（vue-i18n/zod）                                 |
| Medium（未修）   | 焦点窗口 1600 vs 960ms；Checkbox 固定 leading（4K 行高 1.00）；star-font 22–46px 旁路；探针对账只比总数；A→B→A 过滤竞态；记录视图卸载丢状态 |
| 已修             | popup error 隐藏数字（假空库）+ 移除死字段 `loading`；文档计数与引用一批（unit 3746、探针 28/1085、ext 321/77、web 160/44）                 |
| 治理             | `package:patch` 自动 commit/tag 且不重建 → 待裁                                                                                             |
| 终态             | type-check 0、unit **3746**、18 门禁全绿、build/bundle 绿、popup+overlay e2e **5 passed**                                                   |

**未提交未推送。**

## 62. 续轮（2026-12-02，轮 56）：依赖清零 + SPA 令牌单源（ADR-091）

| 项   | 结果                                                                                         |
| ---- | -------------------------------------------------------------------------------------------- |
| 安全 | `vue-i18n` 11.4.12→**11.4.24**、`zod` 4.6.5→**4.6.6**；`npm audit --omit=dev` **high 6 → 0** |
| 根因 | `webui-bridge.css` 无 `@layer` → 压过 `style.css` 的 `@layer base`（与 import 顺序无关）     |
| 修复 | bridge 删 11 条重复别名；浅色 `--warning-on` 改白（3.47 → **5.57**）                         |
| 复核 | on-color 亮色 5.39–6.10 / 暗色 6.85–10.83（全部 ≥4.5）                                       |
| 守卫 | `spa-token-bridge.spec` +2 例；bite：warning 3.47 红、bridge 重复红，复原 6 passed           |
| 终态 | unit **3748**、popup/options e2e **8 passed**、18 门禁 + build + bundle 全绿                 |

**未提交未推送。**

## 63. 续轮（2026-12-02，轮 57）：CSS 共享块 fail-closed（ADR-092）

| 项   | 结果                                                                                           |
| ---- | ---------------------------------------------------------------------------------------------- |
| 关掉 | ADR-090 **H2**：缺块仍挂载、日志默认静默、重试不重新 compose                                   |
| 决策 | 共享六件套缺失 → throw（拆壳+重试）；页级缺失 → 降级 + `onMissing`                             |
| 重试 | `composeCss()` 在 `run()` 内 + 失败不缓存 → 重试真的重新 fetch                                 |
| 测试 | +3 例（缺 base reject / 缺 detail 降级 / 顺序冻结）；bite 去掉 throw → 1 failed，复原 8 passed |
| 终态 | unit **3751**、浮层 e2e **15 passed**、18 门禁 + build + bundle（1398 KiB）全绿                |

**未提交未推送。**

## 64. 续轮（2026-12-02，轮 58）：Web 筛选 A→B→A 竞态（ADR-093）

| 项     | 结果                                                                             |
| ------ | -------------------------------------------------------------------------------- |
| 关掉   | ADR-090 **M3**：显示 B 数据却标记 A                                              |
| 根因   | watcher 只看 loaded、不看 pending；切回 A 不发新请求 → 没有新 ticket 废弃 B 响应 |
| 修法   | 加 `pending`；回到已加载签名但在途时必须重取（`guard.begin()` 废弃旧响应）       |
| 测试   | +1 回归（A→B→A 必须重取 A）；bite 还原旧条件 → 1 failed，复原 3 passed           |
| 终态   | unit **3752**、`web:build` 0、相关 web e2e **3 passed（9.1s）**、18 门禁全绿     |
| 下一轮 | M4 记录视图卸载丢状态（优先模块级单例；KeepAlive 会让全局 `/` 快捷键跨视图存活） |

**未提交未推送。**

## 65. 续轮（2026-12-02，轮 59）：记录视图会话级存储（ADR-094）

| 项   | 结果                                                                                                                 |
| ---- | -------------------------------------------------------------------------------------------------------------------- |
| 关掉 | ADR-090 **M4**：记录→电影→记录丢筛选/分页/选中                                                                       |
| 方案 | 会话级 reactive store + 长生命周期 effectScope（不用 KeepAlive，避免 `/` 快捷键跨视图）                              |
| 坑 1 | 解构 ref 在 `<script setup>` 模板不自动解包 → 整页 length 错误；改 `state.*` / `records.*`                           |
| 坑 2 | 全词替换误伤 class/属性名/i18n 键 + 漏 storeItems/describeError → 3 条 e2e 红；修正后 build + e2e 绿                 |
| 测试 | +3（单例身份/返回刷新不清空/reset）；bite `if(true)` → 1 failed，复原 3 passed                                       |
| 终态 | unit **3755**、web e2e **15 passed**（records+motion+reflow）；最终 battery 13 passed；18 门禁 + build + bundle 全绿 |

**未提交未推送。**

## 66. 续轮（2026-12-02，轮 60）：角色行高与星级字号（ADR-095）

| 项   | 结果                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------- |
| 关掉 | ADR-090 **M6/M7**：固定 leading 压角色行高；star-font 自定义属性旁路                                    |
| M6   | 删 6 处固定 leading（Checkbox/Dialog/Alert/Badge）；新增 `checkRoleLineHeight`，leading-none 仅图标例外 |
| M7   | star-font 22/30/34/38/42/46 → **24/28/48**；守卫解析 `--umm-*font*: Npx`                                |
| bite | Checkbox 加回 leading-5 → ds 红；star-font 改回 22px → ds 红；均复原绿                                  |
| 自证 | ds self-test **36 cases**；`gates:self-test` 10 门通过                                                  |
| 终态 | unit **3755**、web probes **28/28 + 1085 对账**、浮层 e2e **14 passed**、18 门禁 + build + bundle 全绿  |

**未提交未推送。**

## 67. 续轮（2026-12-02，轮 61）：焦点窗口与逐探针对账（ADR-096）

| 项     | 结果                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------ |
| 关掉   | ADR-090 **M1/M2**：1600ms 窗口只采样到 960ms；探针对账只比总数                                         |
| M1     | `maxAttempts = Math.ceil(FOCUS_FLOOR_MS / 16)`；测试断言派生关系；bite 60 → 红                         |
| M2     | 新 `reconcile-assertions.mjs`：集合 + 逐探针计数 + 非空/重复行；3 单测；bite 总数对账 → 红             |
| 集成坑 | 文件名 `ui-states.mjs` vs 文档 `ui-states` → 对账前 strip 后缀                                         |
| 终态   | web probes **28/28 · 1085 逐探针一致**；unit **3758**；18 门禁 + build + bundle + gates:self-test 全绿 |

**未提交未推送。**

## 68. 续轮（2026-12-02，轮 62）：打包治理收口（ADR-097）

| 项   | 结果                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------- |
| 关掉 | ADR-090 最后一项：`package:patch` 自动 commit/tag 且不重建                                      |
| 修法 | 版本写入 → **全新 build** → changelog/ZIP；移除自动 git 操作；`ls dist` → `readdirSync`         |
| 守卫 | +3 单测（禁 git、顺序、跨平台）；bite 插回 git tag → 1 failed，复原 3 passed                    |
| 实测 | `npm run package -- none` exit 0；build+ZIP 成功；HEAD before/after 均 3b6a9c7，无新 commit/tag |
| 闭环 | ADR-090 顶部补「ADR-091…097 全部关闭」说明                                                      |
| 终态 | unit **3761**、18 门禁 + build + bundle + gates:self-test 全绿                                  |

**未提交未推送。**

## 69. 续轮（2026-12-02，轮 63）：Web 首屏预算与记录视图按需加载（ADR-098）

| 项   | 结果                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------- |
| 问题 | 预算只量全部 chunk 之和，首屏不可见；RecordsView 静态进入口                                           |
| 修法 | RecordsView `defineAsyncComponent`；新增 `measureInitial()` 首屏预算（78 KB gzip / 300 KB raw）       |
| 实测 | 首屏 raw **306.0 → 283.6 KB**（−22.4）、gzip **92.5 → 86.6**（−5.9）；总量 gzip +3.1（懒 chunk 开销） |
| bite | 改回静态 import → 首屏预算 1 failed；复原 3 passed                                                    |
| 终态 | unit 3761、相关 web e2e **15 passed**、18 门禁 + build + bundle + web:build + budget 全绿             |

**未提交未推送。**

## 70. 续轮（2026-12-02，轮 64）：色花堂体积归因与压缩（ADR-099）

| 项   | 结果                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------- |
| 归因 | CSS 26.1 KiB / 列表 app 19.1 / 搜索 6.3 / 首页 5.2 / 共享 ≈110 KiB（stub 构建实验）                  |
| 取舍 | CSS 外置需改异步注入 + 4 入口 await + 失败降级，暂不做；先做零风险压缩                               |
| 已做 | 剥离 CSS 模板内注释 **4.3 KiB**；`sehuatang-main` **201.3 → 197.0 KiB**；基线 202 → **198 KiB**      |
| 验证 | styles + motion **54 passed**；Sehuatang e2e **15 passed**；bite 塞回注释 → 199.0 KiB 超基线，复原绿 |
| 终态 | unit 3761、18 门禁 + build + bundle（1393 KiB）全绿                                                  |

**未提交未推送。**

## 71. 续轮（2026-12-02，轮 65）：SPA html lang 同步（ADR-100）

| 项   | 结果                                                                                 |
| ---- | ------------------------------------------------------------------------------------ |
| 问题 | popup/options 静态 `lang="zh-CN"`，locale 切换后屏幕阅读器仍按中文发音（WCAG 3.1.1） |
| 修法 | `useLocaleSync` 挂载与 onChange 同步 `document.documentElement.lang`                 |
| 测试 | 现有用例 +3 断言；bite 去掉切换调用 → 1 failed，复原 5 passed                        |
| 终态 | unit **3761**、popup/options e2e **5 passed**、18 门禁 + build + bundle 全绿         |

**未提交未推送。**

## 72. 续轮（2026-12-02，轮 66）：全量扩展 e2e 认证与 X136 竞态修复（ADR-101）

| 项   | 结果                                                                 |
| ---- | -------------------------------------------------------------------- |
| 全量 | **77 specs / 321 用例：320 passed / 1 failed**（X136 冷启动读 null） |
| 根因 | 只等 Options main 壳，未等异步 OverviewTab 的 text-ui-body           |
| 修复 | 测量前等待真实角色元素；ADR-080「读不到跳过」改为「等待/失败」       |
| 复跑 | X136 **2 passed（3.5s）**；生产代码未改，其余 320 条结果有效         |
| 终态 | unit 3761、18 门禁 + build + bundle（1393 KiB）全绿                  |

**未提交未推送。**

## 73. 续轮（2026-12-02，轮 67）：活文档防漂移（ADR-102）

| 项     | 结果                                                                                                                |
| ------ | ------------------------------------------------------------------------------------------------------------------- |
| 修正   | 8 类退役文案：amber→violet、固定断言数、css-map、`?raw` 导入、失效锚点、usl→umm ink、Toast 旧色、umm:/cva、旧目录树 |
| README | 消除排版重复禁令，补「角色类不叠加固定 leading-*」                                                                  |
| 守卫   | +3 单测（退役清单 / 当前事实 / 目录与例外）；bite violet→amber → 2 failed，复原 3 passed                            |
| 终态   | unit **3764**、doc:check 87 指针、18 门禁 + build + bundle + gates:self-test 全绿                                   |

**未提交未推送。**

## 74. 续轮（2026-12-02，轮 68）：legacy CSS 出包与表格骨架（ADR-103）

| 项           | 结果                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| 压缩         | legacy CSS 模板注释 3.9 KiB；`content.js` **218.7 → 215.0**；基线 219 → **216**；bite 2 KiB → 1 failed |
| 全量 web e2e | **160 passed / 1 failed**：真实行 38 vs 骨架 37（ADR-095 行高余波）                                    |
| 修法         | 骨架块 `calc(1.4*caption+6px)`，随密度档；e2e 基线 38；bite h-5 → 1 failed，复原 4 passed              |
| 终态         | unit **3764**、web probes **28/28 · 1085 一致**、18 门禁 + build + bundle（1382 KiB）+ web:build 全绿  |

**未提交未推送。**

## 75. 续轮（2026-12-02，轮 69）：密度档精确集合守卫（ADR-104）

| 项   | 结果                                                                                           |
| ---- | ---------------------------------------------------------------------------------------------- |
| 问题 | 原守卫只查已存在档的角色；删除整档后剩余档齐全仍绿                                             |
| 修法 | `DENSITY_TIER_WIDTHS=[1920,2560,3200]`；比较缺失/额外/重复档；纯函数保留 expectedWidths 供自证 |
| 自证 | +3 例（缺 2560/3200、多 3840、重复 1920）；ds self-test **36 → 39**                            |
| bite | 删除 1920 档 → `ds:check FAILED (1): missing density tier(s) 1920px`；复原绿                   |
| 终态 | unit **3764**、18 门禁 + build + bundle（1382 KiB）+ gates:self-test 全绿                      |

**未提交未推送。**

## 76. 续轮（2026-12-02，轮 70）：orphan 扫描根 fail-closed（ADR-105）

| 项   | 结果                                                                                  |
| ---- | ------------------------------------------------------------------------------------- |
| 问题 | `collectScope()` 对缺失 root 直接 `continue`，误删目录后守卫仍可能 PASS               |
| 修法 | 缺失/空 root 列入 `scanFailures` → 明确列出并 exit 1                                  |
| bite | 临时移走 `packages/application/src` → `scope scan failed closed (missing)`；恢复 PASS |
| 终态 | unit 3764、18 门禁 + build + bundle（1382 KiB）+ gates:self-test 全绿                 |

**未提交未推送。**

## 77. 续轮（2026-12-02，轮 71）：orphan 注释感知导入图（ADR-106）

| 项   | 结果                                                                  |
| ---- | --------------------------------------------------------------------- |
| 问题 | 注释里的 import/require 被当真实依赖，模块可被误判为「有覆盖」        |
| 修法 | 字符串安全 `stripComments()`；extractImports / barrel 判定共用        |
| 自证 | +2（注释不计、URL 字符串不吞 import）；self-test **8 → 10**           |
| bite | 跳过 stripComments → 1 seed broken（4 specifier）；恢复 10/10         |
| 终态 | unit 3764、18 门禁 + build + bundle（1382 KiB）+ gates:self-test 全绿 |

**未提交未推送。**

## 78. 续轮（2026-12-02，轮 72）：全量 Web 回归与 WebKit 冷启动（ADR-107）

| 项           | 结果                                                                  |
| ------------ | --------------------------------------------------------------------- |
| 全量 Web e2e | **161 用例：160 passed / 1 failed**（WebKit 添加条目对话框 5s 超时）  |
| 根因         | CreateMovieDialog 是 async chunk；同文件抽屉已留 15s，对话框仍默认 5s |
| 修法         | 两处对话框可见性断言 15s；跨引擎 spec **4 passed（1.3m）**            |
| 终态         | unit 3764、18 门禁 + build + bundle（1382 KiB）全绿                   |

**未提交未推送。**

## 79. 续轮（2026-12-02，轮 73）：架构守卫注释感知（ADR-108）

| 项   | 结果                                                                         |
| ---- | ---------------------------------------------------------------------------- |
| 问题 | arch 的 extractImports 未剥注释，注释 @/ 引用产生假依赖边                    |
| 修法 | 共享 `scripts/lib/strip-comments.cjs`；orphan 改 require；arch 先剥离        |
| 测试 | +3 单测；orphan self-test 10/10 不变                                         |
| bite | 注释 `@/libraries/config`：有剥离 PASS；去掉剥离报 D2 越层 FAILED；恢复 PASS |
| 终态 | unit **3767**、18 门禁 + build + bundle（1382 KiB）+ gates:self-test 全绿    |

**未提交未推送。**

## 80. 续轮（2026-12-02，轮 74）：列表徽章并入状态令牌（ADR-109）

| 项   | 结果                                                                           |
| ---- | ------------------------------------------------------------------------------ |
| 问题 | Bilibili/YouTube 列表徽章写死 11px/#fff，详情浮层已用 STATUS_GEOMETRY/on-fill  |
| 修法 | 字号/墨色改用 `--umm-status-badge-font-size` / `--umm-ink-on-fill`，视觉值不变 |
| 守卫 | +2 单测；bite 改回 11px → 1 failed，复原 2 passed                              |
| 回归 | 列表布局/YouTube 单测 **21 passed**；listing e2e **2 passed（8.5s）**          |
| 终态 | unit **3769**、18 门禁 + build + bundle（1382 KiB）+ gates:self-test 全绿      |

**未提交未推送。**

## 81. 续轮（2026-12-02，轮 75）：状态浮层 on-fill 令牌（ADR-110）

| 项   | 结果                                                                                    |
| ---- | --------------------------------------------------------------------------------------- |
| 修法 | FAB/状态按钮/评分/确认/推荐徽章 5 处 `#fff` → `var(--umm-ink-on-fill,#fff)`；视觉值不变 |
| 守卫 | +1 单测；bite 改回 #fff → 1 failed，复原 1 passed；video-overlay 相关 **32 passed**     |
| 体积 | token 字符串 +~17B/处；bilibili 52→53、youtube-homepage 57→58 基线（ADR 说明代价）      |
| 终态 | unit **3770**、18 门禁 + build + bundle（1382 KiB）+ gates:self-test 全绿               |

**未提交未推送。**

## 82. 续轮（2026-12-02，轮 76）：Web 首屏预算棘轮（ADR-111）

| 项   | 结果                                                                                          |
| ---- | --------------------------------------------------------------------------------------------- |
| 收紧 | `initialRaw` 300 → **290 KiB**；`initialJsGzip` 78 → **76 KiB**（当前 283.6 / 72.3）          |
| bite | RecordsView 静态 import → raw 306 → budget 1 failed；复原 3 passed                            |
| 归因 | vapor 227 / runtime-core 137 / i18n 79 / DOMPurify 67 / webui-shadow CSS 45（renderedLength） |
| 终态 | unit 3770、18 门禁 + build + bundle（1382 KiB）+ web:build + budget 全绿                      |

**未提交未推送。**

## 83. 续轮（2026-12-02，轮 77）：全量扩展 e2e 认证

| 项   | 结果                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------- |
| 全量 | **77 specs / 321 用例：321 passed（11.4m）**                                                      |
| 覆盖 | 列表徽章 token、状态浮层 on-fill、legacy CSS 注释出包、表格骨架、豆瓣/色花堂注入层、popup/options |
| 结论 | 轮 76 的 18 门禁 + build + bundle（1382 KiB）+ unit 3770 结果继续有效                             |
| 状态 | **未提交未推送**                                                                                  |

**未提交未推送。**

## 84. 续轮（2026-12-02，轮 78）：umpp 提交计划（未执行）

| 项       | 结果                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------- |
| 规模     | 646 项变更（tracked 161 + untracked 485），ADR 111                                                |
| 计划     | 8 组路径切片 + 3 种粒度（A 单提交 / B 4 切片 / C 8 细粒度）                                       |
| 门禁清单 | type-check/unit/18 门禁/build/bundle/web build+budget/全量 ext e2e/Web e2e + staged diff 逐条展示 |
| 状态     | **未执行** git add/commit/tag/push，等待用户选择与确认                                            |

**未提交未推送。**

## 85. 续轮（2026-12-02，轮 79）：记录视图空闲预取（ADR-112）

| 项   | 结果                                                                                  |
| ---- | ------------------------------------------------------------------------------------- |
| 修法 | 首屏后 `requestIdleCallback`（timeout 2s）/ `setTimeout(1.5s)` 预取 RecordsView chunk |
| 约束 | 预取既有动态 chunk，initial JS 不变；已在记录视图不重复                               |
| 验证 | budget 3 passed、web-records 9 passed（合计 12）、type-check/web:build 通过           |
| 终态 | unit 3770、18 门禁 + build + bundle（1382 KiB）+ web:build 全绿                       |

**未提交未推送。**

## 86. 续轮（2026-12-02，轮 80）：空闲预取的 e2e 证据（ADR-112）

| 项   | 结果                                                                    |
| ---- | ----------------------------------------------------------------------- |
| 断言 | 切 tab 前 `waitForResponse(RecordsView-*.js)`；首屏引用不含 RecordsView |
| bite | 注释调度 → 20s 超时 1 failed；恢复 1 passed                             |
| 回归 | web-records + budget **12 passed**                                      |
| 终态 | unit 3770、18 门禁 + build + bundle（1382 KiB）+ web:build 全绿         |

**未提交未推送。**

## 87. 续轮（2026-12-02，轮 81）：全量 Web e2e 认证

| 项           | 结果                                                         |
| ------------ | ------------------------------------------------------------ |
| 全量 Web e2e | **161 用例：161 passed（8.7m）**                             |
| 覆盖         | 空闲预取不干扰路由 mock/teardown；此前 WebKit 冷启动修复保持 |
| 结论         | 轮 80 的 12 passed + unit 3770 + 18 门禁继续有效             |
| 状态         | **未提交未推送**                                             |

**未提交未推送。**

## 88. 续轮（2026-12-02，轮 82）：词典去重与 early 叶片化（ADR-113）

| 项     | 结果                                                                                                               |
| ------ | ------------------------------------------------------------------------------------------------------------------ |
| 去重   | zh-HK = zh-TW + 17 覆盖（426 键同集）；i18n guard 支持 spread 基底；bite 16/419 不对称 → 红                        |
| 叶片化 | `paintSehuatangBackground` 移入零依赖 `background.ts`；early **28.6 → 9.8 KiB**                                    |
| 体积   | 8 入口 **1382 → 1315 KiB（−67 KiB / −4.8%）**；基线 douban 720 / content 200 / sht 178 / early-douban 70           |
| 验证   | unit **3772**、Sehuatang e2e 15、全量扩展 e2e **321/321（9.8m）**、18 门禁 + build + bundle + gates:self-test 全绿 |

**未提交未推送。**

## 89. 续轮（2026-12-02，轮 83）：豆瓣 early 字幕叶片（ADR-114）

| 项   | 结果                                                                                                                 |
| ---- | -------------------------------------------------------------------------------------------------------------------- |
| 修法 | early 只带 31×4 首帧字幕；零依赖 early-locale；直接 import create-overlay 叶片                                       |
| 体积 | douban-early **68.3 → 21.2 KiB**；8 入口 **1315 → 1268 KiB（−47）**；基线 70→23                                      |
| 守卫 | 字幕表逐键等于完整词典；early 不再 import i18n；i18n 基线清空；cjk 棘轮通过                                          |
| 验证 | unit **3774**、Douban 语言 e2e 26、全量扩展 e2e **321/321（9.6m）**、18 门禁 + build + bundle + gates:self-test 全绿 |

**未提交未推送。**

## 90. 续轮（2026-12-02，轮 84）：early 表 zh-HK 别名（ADR-114）

| 项   | 结果                                                                                    |
| ---- | --------------------------------------------------------------------------------------- |
| 修法 | zh-HK loading 值与 zh-TW 相同 → 对象别名，少 31 条字符串                                |
| 体积 | douban-early **21.2 → 19.5 KiB**；8 入口 **1268 → 1266 KiB**；基线 23→20                |
| 验证 | early 单测 2 passed、Douban 语言 e2e 7 passed、unit 3774、18 门禁 + build + bundle 全绿 |

**未提交未推送。**

## 91. 续轮（2026-12-02，轮 85）：CHANGELOG 汇总（交付准备）

| 项       | 结果                                                                                    |
| -------- | --------------------------------------------------------------------------------------- |
| 文档     | `CHANGELOG.md` 新增 `[Unreleased]` 四段（新增/变更/修复/性能），覆盖 ADR-091…114        |
| 关键数字 | 内容脚本 1398→**1266 KiB**；douban-main 740→716；early 68.3→19.5；Web 首屏 306→283.6 KB |
| 提交计划 | 文档组 71→72（加入 CHANGELOG）                                                          |
| 验证     | format/doc 通过；未改代码，unit 3774 / bundle 1266 继续有效                             |

**未提交未推送。**

| 卫生 | `git diff --check` 清零（20 处 CSS 模板 trailing whitespace）；bundle 1266 KiB 不变 |

## 92. 续轮（2026-12-02，轮 86）：web-ui CSS 独立 asset（ADR-115）

| 项   | 结果                                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------- |
| 修法 | `?url` 发射 `content-scripts/douban-main.css`；挂载前 fetch（缓存/重试）；失败 fail-closed                  |
| 坑   | 内容脚本无 `document.currentScript` → 不能直接用 `?url` 值；运行时用稳定扩展路径                            |
| 体积 | douban-main **716.4 → 671.7 KiB**；8 入口 **1266 → 1221 KiB（−45）**；基线 720→675                          |
| 守卫 | asset 存在且 ≥30 KiB + 双浏览器 WAR 放行 `content-scripts/*.css`                                            |
| 验证 | Douban e2e 26、全量扩展 e2e **321/321（9.7m）**、unit 3774、18 门禁 + build + bundle + gates:self-test 全绿 |

**未提交未推送。**

## 93. 续轮（2026-12-02，轮 87）：性能基线快照

| 项   | 结果                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------- |
| 文档 | `docs/audit/performance-baseline-2026-12-02.md`：8 入口体积/基线、Web 首屏预算、测试/探针计数、剩余候选 |
| 关键 | 内容脚本 **1221 KiB（−177）**；Web 首屏 283.6/290 raw、72.3/76 gzip；unit 3774、ext 321、web 161        |
| 结论 | 剩余大项（vapor/DOMPurify/Sehuatang CSS/i18n）均需单独立项，不与提交批次混合                            |
| 状态 | 未改代码；**未提交未推送**                                                                              |

**未提交未推送。**

## 94. 续轮（2026-12-02，轮 88）：Sehuatang CSS 外置（ADR-116）

| 项   | 结果                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------- |
| 修法 | 构建前提取 7 个静态 chunk → `sehuatang-css/overlay.css`；async attach fetch + 缓存；4 入口 await      |
| 体积 | sehuatang-main **176.7 → 155.7 KiB**；8 入口 **1221 → 1201 KiB（−20）**；基线 178→158                 |
| 守卫 | asset ≥18 KiB + 双浏览器 WAR；失败移除 host/page-style 还原页面                                       |
| 测试 | jsdom 注入真实 CSS（afterAll 清除）；Sehuatang 15 passed、全量扩展 e2e **321/321（9.5m）**、unit 3774 |
| 门禁 | 18 门禁 + build + bundle（1201 KiB）+ gates:self-test 全绿                                            |

**未提交未推送。**

## 95. 续轮（2026-12-02，轮 89）：Web 预算棘轮与全栈认证

| 项      | 结果                                                           |
| ------- | -------------------------------------------------------------- |
| 实测    | JS gzip 103.8 KB；首屏 raw 283.6 / gzip 72.3；JS+CSS 118.6     |
| 预算    | `web-bundle-budget` 从 120/76/290 → **112/74/286**（3 passed） |
| Web e2e | **161/161 passed（8.4m）**                                     |
| Probes  | **28/28 · 1085 条逐探针一致**（232.6s）                        |
| 文档    | ADR-112 补预算收紧；性能基线同步                               |

**未提交未推送。**

## 96. 续轮（2026-12-02，轮 90）：zh-HK override-only 实验（无收益，已回退）

| 项   | 结果                                                                        |
| ---- | --------------------------------------------------------------------------- |
| 实验 | zh-HK 从 spread 派生改为 17 覆盖键 + `t()` 回退 zh-TW；i18n 守卫支持 subset |
| 实测 | 8 入口 1201 KiB → 1200.9 KiB（**约 −0.1 KiB**），3 个 i18n 入口各仅约 0.1   |
| 结论 | Rollup 已去重属性槽；收益不足以抵消回退链、subset 守卫与测试复杂度          |
| 处理 | **已完整回退**到 ADR-113；i18n:check、单测、build、bundle 复跑全绿          |

**未提交未推送。**

## 97. 续轮（2026-12-02，轮 93）：生成 CSS 产物 ignore

| 项   | 结果                                                                         |
| ---- | ---------------------------------------------------------------------------- |
| 修复 | `.gitignore` 加入 `apps/extension/icons/sehuatang-css/`（ADR-116 生成资源）  |
| 验证 | `git check-ignore` 命中 L251；工作区 669→668；bundle 产物仍由 build 脚本生成 |

**未提交未推送。**

## 98. 续轮（2026-12-02，轮 94）：双浏览器 asset 守卫

| 项           | 结果                                                                                   |
| ------------ | -------------------------------------------------------------------------------------- |
| bundle guard | Chrome + Firefox 均校验 `douban-main.css` ≥30 KiB、`sehuatang-css/overlay.css` ≥18 KiB |
| early 字幕   | 增加双向键集等值（完整词典 ↔ early 表），防止额外孤儿键                                |
| 验证         | early 2 passed；`bundle:check` 1201 KiB、双浏览器 asset/WAR 通过                       |

**未提交未推送。**

## 99. 续轮（2026-12-02，轮 95）：Firefox 体积棘轮

| 项           | 结果                                                                                |
| ------------ | ----------------------------------------------------------------------------------- |
| bundle guard | 检测到 `dist/firefox-mv2` 时，用同一 8 入口基线校验 Firefox 产物（缺失/超基线判红） |
| 实测         | Firefox 与 Chrome 字节一致；总 1201 KiB 全绿                                        |
| 卫生         | 删除 `wxt build --analyze` 生成的 `stats.html`，不入库                              |

**未提交未推送。**
