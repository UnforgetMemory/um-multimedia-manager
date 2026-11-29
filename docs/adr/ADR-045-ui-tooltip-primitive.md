# ADR-045: `UiTooltip` 原语——modern-web-guidance 降级路径与可访问性契约

- **日期**: 2026-11-25
- **状态**: Accepted（组件库迁移计划 P4 具名缺口的最后一项；用户目标「统一组件化 + 扩展/web 的 UI」）
- **前置**: ADR-033（iOS 语言与令牌）、ADR-026 D6（命名/结构门禁）、web-ui QUALITY 探针体系
- **依据**: modern-web-guidance `interest-triggered-tooltips`（已检索全文）+ `position-aware-tooltips`（结果页）
- **范围**: `packages/web-ui/src/tooltip/Tooltip.vue`、`component-styles.css`、`index.ts`、README/QUALITY/AGENTS/ci 计数、`ui-states` meta、`apps/web` 3 个消费方 + 画廊、新探针 `ui-tooltip.mjs`

## 背景

组件库迁移计划把 `Tooltip` 列为最后一个具名缺口（Card/Switch/Separator 等已补齐）。实际需求存在：
详情抽屉的图标关闭按钮、工具栏「新建（快捷键 n）」提示、快捷键帮助 `?` 按钮——此前分别用
`aria-label` / 原生 `title`（不可样式化、键盘体验差、无法与 iOS 语言统一）。

指南检索结果（2026-11-25）：原生 **`interestfor` + `popover="hint"` 属 Limited availability（Chrome 149+）**，
而本项目运行时基线是 **Chrome 119**（manifest `minimum_chrome_version`）；CSS Anchor Positioning
（Chrome 157）也不可用。指南明确给出「不支持 hint 时的降级路径」，本 ADR 采用该路径。

## 决策

### D1 运行机制：manual popover（top-layer）+ 自管 interest

- 气泡是原生 `popover="manual"`（Chrome 114+，基线内）→ 进入 **top-layer**，不会被抽屉/表格滚动容器裁切
  （这是本仓既有 Teleport 浮层的真实痛点）；`role="tooltip"` + 稳定 `data-ui-tooltip`。
- 由组件自管 interest：hover 延迟（默认 300ms）/ focus 立即显示 / 离开 120ms 宽限 / 指针可移入气泡
  （WCAG 1.4.13 hoverable）/ Escape 关闭且**不移动焦点**（dismissible；manual popover 原生不做 Escape 关闭，
  由组件 keydown 捕获实现）。
- 定位：JS 读触发器 `getBoundingClientRect()`，默认上方、空间不足翻转到下方、水平居中并夹在视口 8px 内；
  open 期间监听 scroll(capture)/resize 重定位。**不引依赖、不用 Anchor Positioning**（基线不支持）。

### D2 可访问性契约（刻意窄，写在组件头注与 README）

- **触发器必须已有可访问名**（图标按钮 `label` / 按钮文字）；tooltip 不承担命名职责。
- 默认：tooltip 与触发器名字相同 → **不写 `aria-describedby`**（避免重复播报；指南：hint 重复 name 时 add nothing）。
- `describedby`：tooltip 是额外信息（如快捷键）→ 挂 `aria-describedby`，卸载时还原原值。
- 未实现：toggletip/hovercard（无消费方；需要时按指南新增）、rich hint 的 `aria-expanded/aria-details`。

### D3 视觉：全部走既有令牌，不新增主题令牌

反相气泡：`bg-ink` + `text-page`（light 15.25:1 / dark 21:1）、`rounded-popover`（12px）、
`text-ui-small`（12/1.4）、`shadow-popover`；UA popover 默认的 `inset:0;margin:auto` 在
`component-styles.css` 的 `.ui-tooltip-popover` 里清掉（否则 JS 定位无效）。选择反相是刻意的：
两种主题下都保持最高可读对比，且不与 `surface` 卡片撞色（dark 下呈浅色气泡，如 macOS help tag 的观感）。

### D4 消费方（3 处真实场景 + 画廊）

1. `MovieDetail.vue` 抽屉头部图标关闭（`aria-label` 已有 → 默认不挂 describedby）；
2. `MediaHeader.vue`「＋ 新建影片」按钮：tooltip = 快捷键提示（**额外信息** → `describedby`），移除原生 `title`；
3. `ShortcutsHelp.vue` `?` 按钮：tooltip 与 aria-label 相同 → 默认模式，移除原生 `title`；
4. `GalleryView` 新增 Tooltip 分区（两种模式各一例，供探针/视觉验收）。

### D5 守卫与计数（新增原语触发的连锁面）

- 新探针 `apps/web/tests/probes/ui-tooltip.mjs`（**25 条断言**）：mount/hidden-by-default、hover 显示、
  内容/位置（top、顶部翻转、右缘夹取）、token 外观（bg=ink / text=page / radius 12 / 字号 12）、可悬停、
  离开隐藏、focus 立即显示、Escape 关闭且焦点不动、blur 隐藏、describedby 两态、dark 翻转、0 console/page 错误。
- 计数四源同步（`template-consistency` 守卫）：README/QUALITY 探针表行 **21→22**、断言总数
  **1045→1070**；AGENTS 与 `ci.yml` 同文；`ui-states` meta 原语导出 **31→32**、README「现有原语（32）」。
- bite 实证：①移除 Escape keydown 注册 → 探针在「Escape 隐藏」处超时失败；②移除 `aria-describedby` 接线 →
  `tooltip.aria.describedby` 红；均还原后全绿。

### D6 刻意不做

- 不用 `popover="hint"`/`interestfor`（基线不支持；待基线升到 Chrome 149 再评估替换，组件 API 不变）。
- 不加箭头/箭头翻转动画（`position-aware-tooltips` 的箭头属可选项；当前 UI 气泡无箭头更贴近 iOS）。
- 不做 toggletip/hovercard/rich hint（无消费方，YAGNI）。
- 不改动 content-script Shadow DOM 场景（web-ui 原语当前只服务 SPA/web；Shadow DOM 需单独 teleport 方案）。

## 影响与验证

| 项 | 结果 |
| --- | --- |
| `npm run type-check`（6 workspace） | ✅ exit 0 |
| `npm run web:probes`（22 探针 / 1070 断言） | ✅ **22/22、0 失败、0 重试（228s）** |
| `npm run web:e2e`（含 3 个消费方所在界面） | ✅ **151 passed（8.2m）** |
| `test:unit` 全量（含四源计数守卫） | ✅ **3665 passed / 0 failed** |
| 13 项静态门禁 / `build` | ✅ ALL PASS / exit 0 |
| bite 双证 | ✅ 见 D5 |

## 风险与剩余

1. 暗色下气泡是浅色反相（与周围深色表面反差大）——刻意选择高对比；若用户反馈刺眼可改 `bg-surface-2 + text-ink`
   （单文件 + 探针 token 断言同步）。
2. `popover="manual"` 无原生 light-dismiss：tooltip 只由 hover/focus 生命周期与 Escape 管理，符合 hover 提示语义；
   若将来做「点击触发的 toggletip」应改用 `popover="auto"`。
3. 触发器缺可访问名时 tooltip 不会替它命名（契约写死）；由 `web-ui-consumption`/a11y 探针继续守。
4. 探针依赖 `:popover-open` 与 top-layer（Chrome 114+）；若未来兼容更低版本需加降级断言（当前基线 119 安全）。
