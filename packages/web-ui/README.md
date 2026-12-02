# @umm/web-ui

> **设计语言：iOS（HIG）系统色与材质**——角色、派生规则与实测对比度见
> **[docs/architecture/ios-design-system.md](../../docs/architecture/ios-design-system.md)**。
> 质量契约与验证体系（设计契约 / 四层验证 / WCAG 对照 / 已知取舍 / 扩充指南）见 **[QUALITY.md](./QUALITY.md)**。

UMM Web 管理界面的组件库（内部包，非公开发布）。目标：**业务页面不再手写控件样式**（由
`apps/extension/tests/unit/web/web-ui-consumption.spec.ts` 的白名单守卫强制执行），
所有交互原语集中在这里迭代；新组件先上架 `apps/web` 的 dev 画廊，再进业务页面。

## 消费方式

```ts
import { UiButton, UiChip, pushToast, UiToaster } from '@umm/web-ui';
// 公开类型：消费方不再内联重复声明数据形状
import type {
  TableColumn,
  TableRow,
  SelectOption,
  NavItem,
  SideNavItem,
  TabItem,
  BadgeTone,
} from '@umm/web-ui';
```

**公开类型**（各组件模块再导出）：`AlertTone`、`BadgeTone`、`ButtonVariant`、`ButtonSize`、`NavItem`、`SideNavItem`、`TabItem`、`SelectOption`、`SegmentOption`、`SkeletonRounded`、`TableColumn`、`TableRow`、`IconName`、`IconSize`、`IconButtonSize`、`IconButtonVariant`；Toast 的 `ToastItem` / `ToastOptions` / `ToastTone` 由 toast 模块导出。

- 包以 **源码** 形式被 `apps/web` 消费（Vite 直接编译 TS/SFC），无独立构建产物；
- 样式：Tailwind v4 工具类 + `theme.css` 语义令牌 + `component-styles.css` 结构样式；消费方入口
  `apps/web/src/tailwind.css` 负责 `@import '@umm/web-ui/theme.css'`、
  `@import '@umm/web-ui/component-styles.css'` 与 `@source '../../../packages/web-ui/src'`
  （**新组件目录会自动被扫描，无需再登记**）；
- 可移植性约定：`theme.css` 用 `@theme inline`（不向全局 `:root` 发射 `--color-*`/`--default-transition-*`，
  避免污染消费方 Tailwind 默认）；组件内 **不得再写非 scoped `<style>`**——结构样式统一进
  `component-styles.css`（CSS-only / Shadow DOM 消费方不经过 SFC 编译，SFC 内联样式会丢失）；
- 主题：`:root[data-theme='dark']` 切换，不使用系统 `prefers-color-scheme` 作为组件判据。
- 消费方：`apps/web`（管理界面）与扩展 popup/options（经
  `apps/extension/src/libraries/styles/webui-bridge.css`）共用同一套令牌；SPA 的遗留 shadcn 语义别名
  （`--background/--primary/--border/…`）也指向这里（ADR-033 D9），因此两端的按钮、卡片、输入
  与焦点样式是同一套 iOS 语言。

## 令牌（`theme.css`）

令牌分两块：`:root`（亮色值 + **主题无关量**：动效时长/曲线、控件尺寸、圆角、**叠层刻度 `--ui-z-*`**）与
`:root[data-theme='dark']`（只写需要翻转的颜色）。对称性由 `web-ui-tokens.spec.ts` 守卫。

海报/封面兜底渐变专用：`--ui-poster-fallback-1/2`（light 暖纸色 / dark 近黑纸色）—— 应用层通过
`--mv-poster-fallback-*` 别名消费，业务 CSS 不再出现字面色值。

两套主题值同构，只换值不换结构；组件里只出现工具类，不出现色值。

| 组别      | 令牌                                                                                                                                                         | 说明                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| 画布/表面 | `--ui-page` `--ui-surface` `--ui-surface-2`                                                                                                                  | 分组底 / 卡片 / 次级卡片（iOS Grouped）                                          |
| 文字      | `--ui-ink` `--ui-ink-soft` `--ui-muted`                                                                                                                      | 正文 / 次级 / 弱化（三档均 ≥4.5:1，对页面底同样达标）                            |
| 描边      | `--ui-line` `--ui-line-strong`                                                                                                                               | 分隔线 / 强分隔                                                                  |
| 表单边界  | `--ui-control-line`（input/textarea/select/checkbox；默认模式即对白卡 3.44/页面 3.08 ≥3:1）                                                                  |
| 主操作    | `--ui-brand` `--ui-brand-solid` `--ui-brand-solid-ink` `--ui-brand-solid-hover` `--ui-brand-soft` `--ui-brand-hover` `--ui-brand-sheen`                      | systemBlue 派生：文字/图标强调色；实底对（solid/hover/反色白字）；浅底；顶部高光 |
| 材质      | `--ui-material-chrome` `--ui-blur-chrome`                                                                                                                    | iOS Vibrancy：半透明页面底 + 饱和模糊（只用于覆盖内容的层，如顶栏）              |
| 抬升      | `--ui-raised` `--ui-track` `--ui-shadow-card` `--ui-shadow-card-hover` `--ui-shadow-primary` `--ui-shadow-popover` `--ui-shadow-overlay` `--ui-shadow-panel` | 选中项投影 / 分段轨道内阴影 / 卡片 / 悬停 / 主操作 / 下拉浮层 / 对话框 / 抽屉    |
| 尺寸      | `--ui-control-sm`（30px）`--ui-control-md`（36px）                                                                                                           | 同一行控件同高的唯一来源（按钮/输入/下拉/分段）                                  |
| 圆角      | `--ui-radius-control`（10）`--ui-radius-popover`（12）`--ui-radius-panel`（16）                                                                              | 控件 / 浮层 / 面板（胶囊另用 999）                                               |
| 动效      | `--ui-dur-fast/base/slow` `--ui-ease-standard/emphasized/exit`                                                                                               | 时长与曲线唯一来源；离场必须与入场对称                                           |
| 状态      | `--ui-st-{none,wish,doing,done}` + `-soft`                                                                                                                   | 四态色与浅底（`UiBadge` 用）                                                     |
| 反馈      | `--ui-success` `--ui-warn` `--ui-danger`（各含 `-soft`/`-ink`）                                                                                              | 提示条 / Toast / 危险动作                                                        |
| 其他      | `--ui-scrim`                                                                                                                                                 | 浮层遮罩                                                                         |

`@theme` 把上述映射成 `bg-surface` / `text-ink` / `border-line` / `shadow-card` 等工具类；
两套 `:root` 同时声明 `color-scheme`，保证原生 `select` 弹层与滚动条跟随主题。
消费方若**不引入 preflight**（`apps/web` 即如此），原语需自带 `[font-family:inherit]`
与显式 `bg-*`/`border-*`——否则会落回 UA 默认的 Arial、buttonface 底与 2px 黑边。

## 排版刻度（`theme.css` 的角色类，2026-11-06）

统一约束：**固定 px 字号 + 固定行高，不随视口 clamp；双主题同刻度**。
组件只用下列 `text-ui-*` 角色类组合字号/行高，再叠加字重工具类（仅 `font-normal`/`font-semibold`/`font-bold`）。

| 角色类             | 字号 | 行高        | 典型用途              |
| ------------------ | ---- | ----------- | --------------------- |
| `text-ui-display`  | 24px | 1.2         | 页面级大数字/展示标题 |
| `text-ui-title-lg` | 20px | 1.3         | 统计值、次级页标题    |
| `text-ui-title`    | 16px | 1.4         | 区块标题、品牌名      |
| `text-ui-subtitle` | 14px | 1.5         | 表单组标题、强调正文  |
| `text-ui-body`     | 14px | 1.6         | 正文                  |
| `text-ui-body-sm`  | 13px | 1.5         | 紧凑正文、导航        |
| `text-ui-small`    | 12px | 1.4         | 次级标签、说明、计数  |
| `text-ui-caption`  | 11px | 1.4         | 版本号、时间戳、图例  |
| `text-ui-mono`     | 12px | 1.5（等宽） | ID/等宽数据           |

字号令牌：`--ui-font-size-*`（11/12/13/14/16/20/24）；字重：400/600/700；
字体族：`--font-display` 与 `--font-body` 均为 `system-ui / -apple-system / SF Pro /
Segoe UI / PingFang SC` 栈（Apple 平台上即 SF Pro），展示字不再使用衬线体。

**禁止（页面与业务组件）**：旧 clamp `--umm-font-*` 语义类（仅页面级浮层保留）、原始
`text-xs/sm/base/lg`、刻度外字号、任意 `text-[Npx]`、`font-medium/light/extrabold`（不在刻度）、内联 `fontSize`。
**原语内部的例外**：按钮 / 表格行 / 徽标等被探针钉死几何的控件，可使用刻度内的显式 px
（`text-xs`=12 / `text-[13px]` / `text-[11px]`，与 `text-ui-small` / `text-ui-body-sm` /
`text-ui-caption` 同字号）以保持原有紧凑行高；页面侧一律用 `text-ui-*` 角色类，
且角色类上不再叠加固定 `leading-*`（ADR-095）。
守卫：扩展 SPA = `typography-contract.spec.ts`（静态）+ `x128-typography-scale.spec.ts`（运行时）；
web 电影面 = `web-ui-typography.spec.ts`（运行时）。

## 现有原语（32）—— 每行都由探针 `meta.readme.rows` 守护（漏行即红）

| 组件                      | 用途           | 关键 API                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UiButton`                | 按钮           | `variant: primary/secondary/ghost/danger`、`size`、`loading`、`block`、`focus()`（暴露给调用方在按钮卸载后归还焦点）                                                                                                                                                                                                                                                                                                                                  |
| `UiCheckbox`              | 复选框         | `v-model:boolean`、`label`、`hint`、`disabled`、`inputId`、`indeterminate`；原生 input + `peer` 自绘方框                                                                                                                                                                                                                                                                                                                                              |
| `UiCard`                  | 卡片           | 表面、描边、文字与阴影容器；默认插槽组合 `UiCardHeader` / `UiCardContent`                                                                                                                                                                                                                                                                                                                                                                             |
| `UiCardContent`           | 卡片内容       | 默认插槽；提供统一内容内边距                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `UiCardHeader`            | 卡片标题栏     | 默认插槽；标题与辅助内容布局，底部分隔描边                                                                                                                                                                                                                                                                                                                                                                                                            |
| `UiIcon`                  | 图标           | `name`（10 种：chevron-down/check/minus/close/search/search-x/warning/info/film/lock）、`size: 12/14/16/20/28`、`strokeWidth`（默认 2，≥28 装饰用 1.6）；**唯一允许内联 SVG 之处**，`aria-hidden`                                                                                                                                                                                                                                                     |
| `UiIconButton`            | 图标按钮       | `label`（必填，aria-label）、`size: sm/md`（30/36 方形）、`variant: ghost/secondary`、`disabled`、`type`、`title`；`click`                                                                                                                                                                                                                                                                                                                            |
| `UiKbd`                   | 键帽           | `size: sm/md`；**语言中立**（内容由消费方插槽传入）；用于快捷键说明/帮助浮层，等宽字体 + 边框可辨                                                                                                                                                                                                                                                                                                                                                     |
| `UiInput`                 | 单行输入       | `v-model`、`shape: pill/box`、`invalid`、`clearable`（清空按钮）、`clearLabel`、`inputClass`、`name`、`autocomplete`、`title`、`min/max`、`ariaKeyshortcuts`、`required`（→ `aria-required`）（落到内层 input，供读屏「键盘快捷键」列表）、`prefix` 插槽；暴露 `focus()`、`getValue()`、`getSelectionStart()`、`setSelectionRange()`，并转发 `keydown` / `enter` / `blur`                                                                             |
| `UiTextarea`              | 多行输入       | `v-model`、`rows`、`invalid`、`disabled`                                                                                                                                                                                                                                                                                                                                                                                                              |
| `UiSelect`                | 下拉           | `v-model`、`options: {value,label,disabled?}[]`、`shape: pill/box`、`invalid`、`disabled`、`placeholder`、`emptyText`；自绘 listbox（非原生 select）                                                                                                                                                                                                                                                                                                  |
| `UiField`                 | 表单字段壳     | `label`、`forId`、`hint`、`error` + 默认插槽                                                                                                                                                                                                                                                                                                                                                                                                          |
| `UiChip`                  | 标签胶囊       | `color`、`count`、`pressed`、`interactive`、`disabled`、`dot`、`size: sm/md`                                                                                                                                                                                                                                                                                                                                                                          |
| `UiBadge`                 | 状态角标       | `status`（0–3，未知值退化中性）、`tone`、`dot`                                                                                                                                                                                                                                                                                                                                                                                                        |
| `UiSegmentedControl`      | 分段单选       | `v-model`、`options`（可单项 `disabled`）、`disabled`、`role=group`                                                                                                                                                                                                                                                                                                                                                                                   |
| `UiNav`                   | 导航胶囊       | `v-model`、`items: {value,label}[]`、`ariaLabel`、`itemDataKey`（如 `view`→`data-view`）、`size`                                                                                                                                                                                                                                                                                                                                                      |
| `UiSideNav`               | 侧边导航       | `v-model`、`items: {value,label,count?}[]`、`label`、`emptyText`；`<nav>`+`<ul>`+`aria-current="page"`，每项可 Tab ；`SideNavItem` 可选 `icon`（消费方图标组件，装饰性）。                                                                                                                                                                                                                                                                            |
| `UiRating`                | 星级评分       | `v-model:number`、`max`、`ariaLabel`、`clearable`、`size: sm/md`、`showValue`、`valueText`、`disabled`；`role="slider"` 单焦点 + 方向键/Home/End/PageUp/PageDown                                                                                                                                                                                                                                                                                      |
| `UiPagination`            | 分页           | `offset`、`limit`、`total`（>0 时显示「第 X / Y 页」与首页/尾页）、`hasPrev`、`hasNext`、`loading`、`prevLabel`、`nextLabel`、`firstLabel`、`lastLabel`、`pageText`、`jumpable`（跳至页码）、`jumpLabel`、`prevLabel`、`nextLabel`、`statusLabel`、`loadingLabel`、`ariaLabel`；`prev`/`next`/`first`/`last` 事件、复用 `UiButton size="sm"`；**默认标签是语言中性符号（‹ › « »）**，本地化文案由消费方传入                                           |
| `UiEmptyState`            | 空态           | `title`、`hint`、`action` 插槽                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `UiSeparator`             | 分隔线         | `orientation: horizontal/vertical`、`decorative`（默认 true）；语义分隔线用 `decorative=false` 暴露 `role=separator` 与 `aria-orientation`                                                                                                                                                                                                                                                                                                            |
| `UiSkeleton`              | 骨架占位       | `width`（默认 100%）、`height`（默认 1rem）、`rounded: sm/md/lg/full`、`lines`；`aria-hidden`                                                                                                                                                                                                                                                                                                                                                         |
| `UiSwitch`                | 开关           | `v-model`（boolean）、`size: sm/md`（20/24 高轨道）、`disabled`；`role="switch"` + `aria-checked`，Space/Enter 可切换；`aria-label`/`id` 等透传到根按钮                                                                                                                                                                                                                                                                                               |
| `UiTable`                 | 数据表格       | `columns`（key/label/align/width/nowrap/mono；`align: 'right'` 同时作用于表头与单元格并启用 `tabular-nums`）、`rows`、`rowKey`、`selectedKey`、`scrollHint`（窄屏横向溢出时滚动区的可访问名称，默认 `Scrollable table`）、`emptyText`、`loading`、`loadingRows`（>0 时渲染与数据行同高的骨架行，加载不塌陷）、`ariaLabel`；`cell-<key>` 插槽、`row-click` `rowHeader`（该列渲染 `<th scope="row">`）                                                  |
| `UiTabs`                  | 标签页         | `v-model`、`items: {value,label}[]`、`label`、`size: sm/md`、`activation: auto                                                                                                                                                                                                                                                                                                                                                                        | manual`；`panel-<value>` 面板插槽；WAI-ARIA Tabs + roving tabindex，←/→ 自动激活 |
| `UiAlert`                 | 行内提示条     | `tone: error/warn/info/success`、`role`                                                                                                                                                                                                                                                                                                                                                                                                               |
| `UiConfirmDialog`         | 二次确认对话框 | `open`、`title`、`hint`（同时作为 aria description）、`confirmLabel`、`cancelLabel`、`tone`（`danger` 默认 / `primary`）、`loading`、`busyLabel`（loading 期间 sr-only role=status 播报忙碌文案）；**初始焦点落「取消」**（安全侧，不自动聚焦危险键）、取消键在确认键之前（Tab 顺序）、Escape/遮罩 = 取消 、**`width`（sm 默认 / md 宽内容）、默认插槽（风险提示/details/逐表预览矩阵）、`#title` 插槽（图标+标题组合，aria-labelledby 仍指向标题）** |
| `UiDisclosure`            | 折叠面板       | `v-model:boolean`、`label`、`disabled`、`triggerClass`、`contentClass`；原生按钮接 `aria-expanded` / `aria-controls`，关闭面板保留 DOM 但设为 inert                                                                                                                                                                                                                                                                                                   |
| `UiDialog`                | 对话框         | `open`、`title`、`panelClass`、`beforeClose`（关闭闸门）、`description`（渲染说明并接 `aria-describedby`）；焦点陷阱/Escape/遮罩关闭 ；**默认插槽为面板内容、`#title` 插槽可组合图标/富文本标题（aria-labelledby 指向标题节点）**                                                                                                                                                                                                                     |
| `UiDrawer`                | 侧边抽屉       | `open`、`label`、`panelClass`、`beforeClose`（关闭闸门）；窄屏占满视口                                                                                                                                                                                                                                                                                                                                                                                |
| `UiTooltip`               | 悬停/聚焦提示  | `label`、`placement: top/bottom`、`delay`、`describedby`（补充信息才挂 aria-describedby）；触发器须已有可访问名；top-layer `popover`，Escape 可关、可悬停、自动翻转/夹取                                                                                                                                                                                                                                                                              |
| `UiToaster` + `pushToast` | 轻提示         | `pushToast(msg, { title, tone, duration, actionLabel, onAction, sticky })`（`title` = 可选粗体标题行）；宿主在应用根挂载一次（模态期间可点 ⇒ 建议 body 级）；同屏上限 5、悬停/聚焦与**浮层打开期间暂停倒计时（含暂停期间新进提示；浮层期间提示本体不拦截指针，仅按钮可点）**、sticky 优先保留                                                                                                                                                         |

浮层行为基元：`useOverlay` / `pushOverlayLayer` / `focusableElements` / `trapTab`
（`composables/use-overlay.ts`）。Dialog 与 Drawer 共用 `useOverlay`；非模态浮层（下拉/菜单）
用 `pushOverlayLayer` 只加入 Escape 栈顶派发，不锁滚动、不抢焦点。
尺寸测量基元：`useMeasuredElement`（`composables/use-measured-element.ts`）——Tabs /
SegmentedControl / Table 共用「挂载首测 + ResizeObserver + 字体就绪复测 + 依赖变化复测 +
卸载清理」，几何计算仍留在各原语内（坐标语义不同）。

> 这里写行为约定；「哪条承诺由哪个探针/e2e 证明」见
> [`QUALITY.md` 的「交互承诺 → 证据」](./QUALITY.md)（双向引用）。

## 交互态约定（2026-10-23 硬化）

- **进度型提示**：长任务用 `duration: 0` + `sticky: true`（不被后续提示顶掉）；
  结束/失败必须显式 dismiss；**用户提前关闭进度条不取消后台任务**，完成反馈照常出现。
- **Toast 暂停**：悬停或聚焦提示栈时 `pauseToasts()`、离开 `resumeToasts()`（引用计数，hover 与
  focus 可同时成立）。WCAG 2.2.1「Timing Adjustable」——用户正在读的时候不该继续倒计时；
  恢复后按**剩余**时间关闭，被手动关闭的条目不会被恢复复活。
- **Toast 同屏上限**：队列最多 `MAX_TOASTS = 5` 条，超出顶掉最旧（并清理其定时器）。
  无上限时自底向上堆叠会顶出视口上沿（实测 390×844：单条 43px + 9px 间距 ⇒ 17 条即溢出，
  20 条需 1031px > 可用 824px），用户既看不到也点不到关闭钮。
- **Button loading 几何稳定**：spinner 绝对居中覆盖、文案 `invisible` 仍占位 —— 切换 loading 时按钮宽高不变
  （否则同排的「取消」会被推走）；`aria-busy` 同步。
- **图标按钮**：`UiIconButton` 专供纯图标按钮，`label` 必填（aria-label），
  图标本身标 `aria-hidden`；方形 30/36 与同行控件同高，五套态与 `UiButton` 同源。
- **EmptyState 视觉锚点**：`#icon` 插槽渲染在标题上方（宿主容器 `aria-hidden`，语义仍由标题/提示承担），
  与标题间距 16px；电影模块无匹配用放大镜、空库用胶片图标。
- **数值列右对齐**：`align: 'right'` 的表头与单元格一起右对齐并开 `tabular-nums`
  （数字位纵向对齐才好比对）；文本列保持左对齐。
- **Table 加载骨架**：`loadingRows > 0` 时渲染与数据行同高（应用内 37px）的骨架行，
  并在 `sr-only` 里保留 `role="status"` 的「加载中…」——换库加载不再整表塌陷跳动。
- **分页大集合**：`total` 传入时 `UiPagination` 增加「首页/尾页」与「第 X / Y 页」
  （269 页只靠上一页/下一页翻不现实）；边界页按钮自动禁用，`total` 缺省时保持原两按钮形态。
- **Tabs 激活模式**：`activation` 两种 WAI-ARIA 模式——`auto`（默认）方向键**直接激活**；
  `manual` 方向键**只移焦点**、Enter/Space 才激活（标签多或内容重、切过去就发请求时用）。
  两种模式都是 roving tabindex：整组一个 Tab 位，`tabindex` 跟随焦点标签。
- **Table 空态动作**：`#empty` 插槽可替换空行内容（默认渲染 `emptyText`），消费方据此放
  「清除筛选条件」之类的出路；`showEmpty` 只在 `!loading && rows.length === 0` 时成立。
- **Table 行导航**：行用 **roving tabindex**（整表一个 Tab 位），↑/↓/Home/End 在行间移动、
  Enter 触发 `row-click`。50 行表若每行都是 Tab 位，键盘用户要按 50 次才能到分页；
  `tabindex` 跟随焦点行，数据变化时自动钳制。
- **Table 行表头**：`columns[].rowHeader` 让该列渲染 `<th scope="row">`，读屏在单元格间移动时
  播报行上下文；防御样式只钉 `thead th`（600），`tbody th` 保持 400 与正文同粗细。
- **SideNav**：竖向列表导航（库/分组）。`<nav aria-label>` + `<ul>/<li>` + 按钮，选中项
  `aria-current="page"`；与 `UiNav`（顶栏胶囊、roving tabindex）不同，侧栏是长列表，**每项都可 Tab**，
  读屏按列表逐项浏览更自然。窄屏由消费方改为横向滚动（`.stores ul` 覆写）。
- **对话框高度**：面板 `max-h-[calc(100dvh-1.5rem)]` + `overflow-y-auto`——模态期间 body
  滚动是锁死的，若面板不封顶，内容高于视口（横屏手机/分屏/放大）就会被裁掉且无法滚动。
  实测 390×360：修复前面板 469px、越界 **121px**、末位字段不可达；修复后面板 336px、内部可滚、
  「创建」按钮能滚进视口。
- **背景 inert**：模态浮层（Dialog/Drawer）打开时给应用根（`#app` / `[data-overlay-root]`）加
  `inert`——背景对读屏与指针都不可达，不必只依赖焦点陷阱；关闭时**先撤 inert 再归还焦点**
  （否则焦点目标还在 inert 子树里，`focus()` 会被忽略）。非模态层（`pushOverlayLayer`）不触发。
- **强制色下的遮罩**：`forced-colors` 会把背景色强制成 Canvas（白），黑色遮罩会退化成"白色薄纱"；
  `.ui-overlay-scrim` 声明 `forced-color-adjust: none` 保留压暗语义（实测背景内容明显变暗、面板靠
  CanvasText 边框与背景分隔）。
- **浮层叠加**：Dialog/Drawer 共用 `useOverlay` 的模块级打开栈——只有**栈顶**响应 Escape 与 Tab
  环绕（下层不抢键盘），背景滚动锁按引用计数（第一个打开时锁、最后一个关闭时还原），
  焦点按各浮层自己的 previousFocus 回归（关闭对话框回到打开它的抽屉按钮）。下拉用
  `pushOverlayLayer` 压入同一栈：对话框内打开下拉时，第一次 Escape 只关下拉，第二次才关对话框。
- **页面地标**：`apps/web` 每个视图都有唯一 `<main id="main-content" tabindex="-1">`；
  `App.vue` 首位是「跳到主内容」跳转链接（键盘首个 Tab 才出现，回车把焦点送到 main）。
- **焦点环**：所有可聚焦控件 `focus-visible` 品牌环 = 2px solid `--ui-brand`，offset 统一 2px
  （表格行为了不裁切用 -2px 内嵌）；`transition` 必须显式列属性，禁止 `all` / `outline-color`
  （否则环会淡入；`transition-colors` 含 `outline-color`，行/标签一律用 `transition-[background-color]`
  或 `transition-[color]`）。
- **增强对比 / 减弱动效**：`theme.css` 另有两组环境适配——`@media (prefers-contrast: more)` 只加深
  「分隔线 + muted 文字」（light muted 4.77→**6.79**、dark 6.40→**11.18**，品牌/状态色不动）；
  `@media (prefers-reduced-motion: reduce)` 全局把 animation/transition 收敛到 0.01ms
  （保留 `transitionend` 语义），组件内 pulse/slide/pop 另有各自的 `motion-reduce` 兜底。 `prefers-contrast: more` 下 `--ui-line-strong`（控件边界）必须达到 **WCAG 1.4.11 的 3:1**：
  light `#9a8f7d`（3.18:1）、dark `#766a5a`（3.38:1）——默认主题仍保持柔和描边。

- **强制色（Windows 高对比）**：`theme.css` 有 `@media (forced-colors: active)` 兜底——
  选中态（`aria-current` / `aria-selected` / `aria-pressed`）与 `:focus-visible` 一律补 2px
  系统色 `Highlight` outline。原因：强制色下背景色被系统色覆盖，仅靠底色区分的选中态会「消失」
  （实测 nav 选中底在强制色下与未选中同为 Canvas）。
- **toast 动作闭包必须由仍存活的父级持有**：弹出 toast 的组件可能先被关闭（抽屉/对话框），
  撤销/重试闭包若留在它里面会静默失效（服务端成功但 UI 不刷新）；回调也须可重入安全
  （行动按钮同帧双击只执行一次，退出动画期间的 DOM 点击会被 handled 集合吞掉）。
- **失败可重试**：撤销/回写失败的错误 toast 必须带「重试」行动（actionLabel），重试重放同一闭包。
- **初始焦点约定**：确认类对话框用 `UiConfirmDialog`（打开即聚焦安全侧「取消」）；
  表单类对话框用 `initialFocus="first"`（聚焦第一个字段）；纯信息/列表浮层保持默认 `panel`。
- **禁用**：可交互原语（Button/Chip/Segmented）用 `pointer-events-none` + `opacity-50`，
  hover/active 类只在「可交互且未禁用」时挂载，避免 disabled 残留 hover。
- **Field 无障碍自动接线**：`UiField` 挂载/更新后把 `hint`/`error` 的 id 注入控件
  （`aria-describedby`，与控件已有的值合并去重），有 `error` 时补 `aria-invalid="true"`；
  控件按 `forId` 定位、缺省取字段内第一个表单控件；卸载时摘掉自己注入的 id，
  切换 hint↔error 不残留悬空引用（实测 initial→hint、withError→仅 error+invalid、cleared→全清）。
- **表单三态**：Input/Textarea/Select 均有 `invalid`（danger 描边 + `aria-invalid`）、
  `disabled`（降透明 + 不响应 hover）、`focus-visible` 环；Select 聚焦用 `focus-visible` 而非 `focus`。
- **Select（自绘 combobox）**：触发器 `<button role="combobox">`，弹层 `role="listbox"`、选项
  `role="option"`；焦点常驻触发器，用 `aria-activedescendant` 标活动项（不搬 DOM 焦点）；
  ↑/↓ 循环（跳过 disabled）、Home/End 首尾、Enter/Space 选中、Esc 关闭、Tab 关闭、500ms 内
  type-ahead 前缀匹配；点击外部关闭，滚动/缩放重新定位，空间不足自动向上翻转；弹层 Teleport 到
  body（`z-80`），不会被对话框或 `overflow` 容器裁切。**API 与原生版本保持兼容**（`v-model` /
  `options` / `shape` / `inputId` / `invalid`），消费点无需改动；`inputId` 落在触发器按钮上，
  `<label for>` 依旧有效。
- **动效**：入场/离场必须对称——Dialog 8px 上浮 ↔ 4px 回收、Drawer 24px 侧滑 ↔ 16px 回收、
  Toast 10px 浮入 ↔ 6px 让位（剩余项 move 补位）、下拉 scale 0.97 淡入淡出；按钮 hover 抬升 1px、
  active 回位并换内凹阴影；Tabs/Segmented 用滑块/指示器滑动；时长与曲线只取
  `--ui-dur-*` / `--ui-ease-*`，`prefers-reduced-motion` 由 `theme.css` 全局收敛。
- **Checkbox**：原生 `<input type="checkbox" class="peer sr-only [font-family:inherit]">` 承载语义与
  Space 切换；方框走 `peer-checked` / `peer-focus-visible` / `peer-disabled`，焦点环 2px 品牌 + offset 2px；
  `hint` 自动生成 id 并由 `aria-describedby` 关联。注意 `[font-family:inherit]` 必须落在 input 自身
  （UA 对表单控件强制 Arial，祖先 inherit 无效）。
- **Skeleton**：纯展示，`aria-hidden="true"` + `role="presentation"`；`animate-pulse` +
  `motion-reduce:animate-none`；`lines>1` 时末行 60% 宽。
- **Nav**：`<nav>` + 按钮 + `aria-current="page"`；roving tabindex（整组一个 Tab 位，←/→ 循环移焦点、
  Home/End 首尾，方向键**不激活**，Enter/Space 才切换）；焦点环 2px 品牌 + offset 2px；
  选中 `bg-ink text-page`（dark 自动反转），未选中 `bg-transparent text-muted hover:text-ink`。
- **Pagination**：`<nav>` + 两个 `UiButton size="sm"`（不重写按钮样式）；禁用用原生 `disabled`
  （键盘/点击由 UA 抑制、AT 直接播报，不叠加 `aria-disabled`）；位置文案 `aria-live="polite"`，
  loading 时追加 `role="status"` 文案并同时禁用两钮；`flex-wrap` 保证 390 不溢出。
- **Rating**：根 `role="slider"` 单焦点（星按钮 `tabindex="-1"` + `aria-hidden`），
  读屏只需一次 Tab；←/↓ −1、→/↑ +1、Home 0、End max、PageUp/PageDown ±2；点击第 n 颗 = n，
  `clearable`（默认 true）点当前值归 0；hover 只做预览不改 model；焦点环 2px 品牌 + offset 2px。
- **Tabs**：`role="tablist"`/`tab`/`tabpanel` 三件套；面板 `v-show` 保留 DOM（切组不丢表单状态）；
  roving tabindex（整组一个 Tab 位），←/→ 自动激活并移焦点、Home/End 首尾；下划线是**单条 2px
  滑动指示器**（测量标签矩形，位移/宽度同时过渡，支持换行），与胶囊 `UiNav` 区分：
  Nav 是顶层视图导航（`aria-current`），Tabs 是页内内容分区（`aria-selected`）。
- **Table**：原生 `<table>` 语义 + `th[scope=col]` + `sr-only` caption；可点击行**不加** `role=button`
  （保表格语义），用 `tabindex="0"` + Enter 触发 `row-click`；`aria-selected` 仅在传 `selectedKey` 时输出；
  行过渡只列 `background-color`（避免焦点环淡入）。组件内 `.ui-table` 规则用于压过消费方未分层的
  全局 `th/td` 样式（unlayered 优先于 Tailwind utilities 层）。
- **浮层兜底**：Dialog/Drawer 面板对插槽里的原生 `<button>` / `<a href>` 追加
  `.ui-overlay-panel :is(button, a[href]):focus-visible`（2px 品牌环），
  调用方即使不用 `UiButton` 也不会丢焦点可见性。
- **主题对比**：文字/背景 ≥4.5:1、非文本 ≥3:1；`UiField` 错误文案走 `text-danger-ink`
  （`text-red-600` 在深色下仅 3.70:1，已移除）。
- **CI 不变式**：`apps/web/tests/e2e/web-ui-invariants.spec.ts` 随 `npm run web:e2e` 跑，守
  「每个焦点位 ≥2px 品牌环（含组合型原语的壳环 / 卡片海报位环）、Rating slider 语义与 step 步进、
  Table 原生语义、Pagination `nav[aria-label]`、390 无横向溢出、console 0」。
- **动效令牌化**：`web-ui-invariants` 采样页面全部「真的在过渡」的元素，断言 `transition-duration`
  只取 `--ui-dur-fast|base|slow` 且无 `transition-all`（初始值 `all` + 0s 不算）。本轮据此发现并修掉
  应用侧三处手写 `.15s/.18s ease`。
- **原语探针**（`apps/web/tests/probes/`，`npm run web:probes` 一键跑 28 个探针、**1085 条断言**；
  画廊实验台与结果收集在 `probes/helpers/{lab,report}.mjs`，ADR-067）：

  | 探针                       | 断言 | 覆盖                                                                                                                                                             |
  | -------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `ui-states.mjs`            | 119  | UA 默认样式、focus-visible 环、hover·active·disabled·loading·invalid 矩阵、画廊 UiKbd 尺寸/等宽/边框（light+dark）                                               |
  | `ui-contrast-text.mjs`     | 3    | 探针与画廊全部文本节点的 WCAG 对比度（正文 4.5 / 大字 3.0，light+dark）                                                                                          |
  | `ui-overlay-toast.mjs`     | 102  | Dialog/Drawer 内部焦点环与焦点陷阱、Toaster 关闭钮、Checkbox/Skeleton/Nav/Table 新原语                                                                           |
  | `ui-exports-sync.mjs`      | 5    | **静态**（不启浏览器）：index.ts 导出数=32、README 计数与 API 表行、画廊演示覆盖、README 公开类型                                                                |
  | `ui-checkbox-skeleton.mjs` | 54   | 复选框三态 + Space 原生语义 + 骨架动效                                                                                                                           |
  | `ui-switch.mjs`            | 20   | 开关：role=switch/aria-checked、鼠标+Space 切换、禁用不响应、md 44×24 / sm 36×20、on=brand/off 区分、滑块 surface+位移、胶囊圆角、dark 翻转、0 console/page 错误 |

| `ui-table.mjs` | 61 | 表头语义、行表头、roving tabindex、**数值列右对齐 `tabular-nums`**、**横向溢出滚动区（tabindex=0/region/名称/渐隐提示）**、几何 |
| `ui-tabs.mjs` | 46 | tablist/tab/tabpanel 语义、roving、**auto+manual 两种激活**、指示器几何、焦点环、dark |
| `ui-pagination.mjs` | 60 | 上/下页、**首页/尾页 + 第 X/Y 页**、**跳至页码（夹取/非数字/键盘）**、边界禁用、状态播报 |
| `ui-overlay.mjs` | 53 | Dialog/Drawer 语义与背景 inert、滚动锁、焦点陷阱、Escape/遮罩关闭与焦点归还、右对齐、叠加栈（只关栈顶）、dark、beforeClose 闸门 |
| `ui-overlay-nested.mjs` | 20 | 嵌套「默认关闭」浮层不偷滚动锁；UiConfirmDialog 语义/按钮顺序/确认取消/Escape/loading 闸门与忙碌播报 |
| `ui-input.mjs` | 72 | Input/Textarea：壳与原生 UA 清理、box/pill 外形、hover 描边、**focus-within 壳环**、invalid→danger 令牌、**keydown/enter/blur 转发、原生属性与选区 API** |
| `ui-nav.mjs` | 35 | 胶囊导航三态、roving tabindex、键盘 |
| `ui-select.mjs` | 38 | combobox/listbox/option 语义、`aria-activedescendant`、键盘、**type-ahead**、teleport、外部点击、禁用、形状、**chevron/对勾图标存在**、选中行双指示 |
| `ui-sidenav.mjs` | 33 | nav/ul/li 语义、唯一 `aria-current`、计数徽标、UA 清理、每项 Tab 可达、hover/选中态、空态、dark |
| `ui-field.mjs` | 28 | label-for 接线、hint/error → aria-describedby·aria-invalid、error 覆盖 hint、卸载摘除 |
| `ui-toast.mjs` | 29 | 同屏上限（顶掉最旧）、容器不套 aria-live、每条 role/aria-live 与 tone 对应、几何与文案、悬停暂停、关闭钮、深色与强制色 |
| `ui-toast-actions.mjs` | 25 | 行动按钮（撤销）、同帧双击只执行一次、sticky 免淘汰、暂停/恢复的引用计数与剩余时间、浮层深度联动、堆叠与 320px 窄屏几何 |
| `ui-cleanup.mjs` | 28 | 生命周期清理：Dialog 开关 ×5 / Select 开关 ×5 / **展开时卸载** / toast 推3关3 之后，`window`/`document` 监听器总账回到基线（防泄漏叠加） |
| `ui-surfaces.mjs` | 16 | UiDisclosure 键盘/ARIA/折叠与过渡、UiCard 组合结构与类契约、UiSeparator 方向与装饰/语义模式、UiButton defineExpose({ focus }) |
| `ui-surfaces-feedback.mjs` | 58 | UiAlert 四 tone 与 role、UiBadge 品牌/中性 + 圆点、UiChip aria-pressed/count/禁用、UiEmptyState 结构 + action 插槽、UiSegmentedControl 语义与指示器几何、dark 下配色可读 |
| `ui-rating.mjs` | 40 | slider 语义、step、键盘、对比度、**星形字号 == 角色令牌**（title/body，密度档自动跟随） |
| `ui-icon-button.mjs` | 27 | 方形几何 30/36、aria-label/title、ghost/secondary 配色、hover/active、焦点环、disabled、dark |
| `ui-tooltip.mjs` | 25 | hover/focus 显示、Escape 关闭且焦点不动、可移入气泡、上下翻转/水平夹取、token 颜色/圆角/字号、aria-describedby 两态、dark、0 错误 |
| `ui-icon.mjs` | 19 | 唯一 SVG 本体：24 viewBox、尺寸刻度渲染值、描边 2/1.6、currentColor、aria-hidden/focusable、10 图标形状数、深浅主题颜色跟随 |
| `ui-forced-states.mjs` | 30 | **强制色**：复选框选中/半选用系统 Highlight/HighlightText（与未选可辨）、评分 ★/☆ 形状区分（不靠颜色）、Space 仍可切换 |

| `ui-contrast-modes.mjs` | 29 | 增强对比（`prefers-contrast: more`）：弱化文字 muted ≥4.5:1、控件边界 line-strong ≥3:1（WCAG 1.4.11），浅色/深色两套 + 关闭后覆盖撤销 |
| `ui-motion-prefs.mjs` | 10 | 减弱动效（`prefers-reduced-motion: reduce`）：Skeleton 脉冲 / Segmented 滑块 / Button / Rating 的动画与过渡必须收敛 ≤0.02s、iteration=1；关闭后动效恢复 |

前置：**CI/全新环境直接 `npm run web:probes`**（runner 自起 Vite dev + 本地 API 并清理）；本地已有 dev server 时设 `UMM_WEB_URL` 复用。
截图落 `apps/web/test-results/probes/`。

## 新增一个原语的步骤

1. `src/<name>/<PascalName>.vue`（文件夹 kebab-case，组件 PascalCase）；
2. 只用 `--ui-*` 语义令牌 / 主题映射出的工具类（`bg-surface`、`text-ink`、`border-line`…），
   不写死色值；
3. 交互组件必须带 a11y 语义（`aria-pressed` / `role=dialog` / `aria-label`）；
4. 在 `src/index.ts` 导出为 `Ui<Name>`；
5. 在 `apps/web/src/ui-gallery/GalleryView.vue` 上架（含变体与状态）；
6. 跑 `npm run type-check -w @umm/web-ui`、`npm run web:build`、`npm run web:e2e`。

## 默认文案（语言中立）

原语库**不内嵌任何中文文案**：标签/提示的默认值是符号或英文兜底 ——
分页 `‹ › « »`（页码/范围是纯数字）、`Clear`、`No data`、`Loading…`、`Close`。
真正的本地化文案由消费方传入（`t(...)`）。

> 背景：`UiPagination` 曾把「首页/尾页」当默认值，英文界面直接泄漏中文；
> 随后排查发现 Input/Table/Toaster 也有中文默认。现在由单测
> 「原语库不得内嵌中文文案」兜住（扫 `.vue`/`.ts`，剥注释后出现 CJK 即失败）。

## 约束

- 不引入运行时依赖（仅 Vue）；不引 Tailwind 之外的 CSS 框架；
- 组件不承载业务语义（文案、数据、请求全部由调用方注入）；
- 单文件 ≤600 行（`size:check`），文件命名受 `naming:check` 约束；
- `.ts` 模块（composables/工具）需有单测引用（`orphan:check`），`.vue` 不在此列。
