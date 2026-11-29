# ADR-035: SPA 收敛为单一 Tailwind 入口并移除 `umm:` 前缀

- **日期**: 2026-11-23
- **状态**: Accepted（面板决策：「清掉遗留 `umm:` 前缀体系（约 1400 处 → 无前缀）」）
- **前置**: ADR-026 D8（Tailwind 前缀体系为内容脚本注入保护而引入）、ADR-033 D9（SPA 语义别名指向 `--ui-*`）、ADR-034（浮层并入 iOS 语言）
- **范围**: `apps/extension/src/libraries/styles/`（`style.css` / 删除 `webui.css`）+ SPA 模板类名

## 背景

扩展 SPA 曾长期跑**两套并行的 Tailwind 构建**：

| 入口 | 构建形态 | 用途 |
| ---- | -------- | ---- |
| `style.css` | `@import 'tailwindcss' prefix(umm)` | 旧 shadcn 体系：模板写 `umm:flex`，避免与宿主页面 class 冲突（内容脚本注入场景的遗留约束） |
| `webui.css` | 无前缀（theme + utilities 分层） | `@umm/web-ui` 组件与迁移后的新代码：`flex` / `text-ui-title` |

问题：
1. SPA（popup/options）是**扩展自己的页面**，不存在「与宿主 class 冲突」问题，前缀纯属迁移期包袱；
2. 两套构建让同一设计语言出现两种写法（`umm:flex` 与 `flex` 并列），也逼着每个组件决定「我属于哪套」；
3. 双 CSS 入口在产物里形成多 chunk，曾出现某一页 chunk 缺少 web-ui 工具类的隐患。

## 决策

### D1 单一入口 = `style.css`（无前缀）

- `style.css` 改为：`tokens.static.css` → `@import 'tailwindcss'` → `@import '@umm/web-ui/theme.css'` → `@import '@umm/web-ui/component-styles.css'`；
- 追加 `@source '../../../../../packages/web-ui/src'` 与 `@source '../../'`（web-ui 源码 + SPA 模板都要被扫描）；
- 保留 `@custom-variant dark (&:where(.dark, .dark *))`（`theme.ts` 用 `.dark` class 驱动，与 `data-theme` 双写）；
- 删除 `webui.css`（内容已全部并入；备份见 `.um.agents/tmp/pre-prefix-merge/`）。

### D2 模板类名去前缀

`umm:` → 空，共 **417 处 / 12 文件**（options 6 tab + popup + `HeatmapCalendar` + `badge` cva + `SectionContainer`）。
**不动的 `umm:`**：存储键 `umm:appearance`、缓存键 `umm:cache:*`、注释里的历史描述 —— 它们不是 Tailwind 前缀，由 codemod 的「存储键白名单 + 中止」保护。

### D3 保留 `umm-` 命名的样式类

`--umm-*` 变量与 `.umm-*` 类名（组件语义类、legacy 注入样式）**全部保留**：它们不是 Tailwind 前缀，改名成本高、无收益。
注意区分：`umm:flex`（前缀，删除）vs `.umm-detail-root`（类名，保留）。

### D4 守卫跟随

- `ds:check` 的 `checkRefs('style.css', …, allowWebuiTheme=true)` 继续成立（单入口仍引用 `--ui-*`，且必须能在 `packages/web-ui/src/theme.css` 解析）；
- `template-consistency` 的「模板组件必须 import」扫描覆盖 SPA（ADR-034 波次已加），类名变化不影响；
- 新增守卫（可选后续）：扫描 `src/**/*.vue|ts` 中残留的 `umm:` **Tailwind 前缀用法**（排除存储键白名单），防止回潮。本轮先以「产物里无 `.umm\:` 规则」+ 代码 grep 为证据。

## 影响与风险

- **风险 1：级联顺序变化**。原 `style.css`（未分层）+ `webui.css`（`layer(theme/utilities)`）双入口，合并后统一由 Tailwind 的 layer 顺序决定。已核对：popup/options 全 tab 截图与迁移前同源一致（popup 统计块现为 `UiCard` 表面：16px 圆角 + `shadow-card`，与 options 卡面统一）。
- **风险 2：漏扫类名导致样式缺失**。`@source '../../'` 覆盖 `src` 全树；构建后产物检查：`.umm\:flex` 不存在、`.flex`/`.text-ui-title`/`.bg-fill-muted`/`:where(.dark …)` 均存在。
- **回滚**：`style.css` 单文件 + `webui.css` 备份 + 12 个模板文件的 codemod（可脚本逆操作）。

## 落地记录（2026-11-23）

| 改动 | 文件 | 结果 |
| ---- | ---- | ---- |
| 单入口合并 | `libraries/styles/style.css` | `@import 'tailwindcss'`（去 prefix）+ web-ui theme/component-styles + `@source` 两条；81 行新头部 |
| 删除第二入口 | `libraries/styles/webui.css`（已删，备份 `.um.agents/tmp/pre-prefix-merge/`） | `main.ts`（options/popup）只 import `style.css` + `webui-bridge.css` |
| 模板去前缀 | 13 个文件 / **419 处** | options 6 tab + 2 子面板 + popup + HeatmapCalendar + badge cva + SectionContainer + PlatformPanel |
| 产物核对 | `dist/chrome-mv3/assets/*.css` | 无 `.umm\:` 规则；`.flex` / `.text-ui-title` / `.bg-fill-muted` / `:where(.dark` / `.dark\:bg-state-success\/20` 均存在；大 CSS chunk 109KB → **91KB** |
| 视觉核对 | 6 tab + popup 截图 `.um.agents/tmp/shots/noprefix-*.png` | 与迁移前同源一致；popup 统计块现为 `UiCard` 表面（16px 圆角 + shadow，实测）与 options 卡面统一 |
| 新增守卫 | `tests/unit/web/template-consistency.spec.ts` | 「SPA 不再使用 `umm:` Tailwind 前缀（ADR-035）」：扫 SPA 全树，存储键白名单放行；实测抓住 PlatformPanel 2 处漏网并已修 |
| 文档 | 本 ADR、ADR-033 D9 指针、`extension-ui-webui-migration.md` 状态、`packages/web-ui/src/component-styles.css` 注释 | 全部指向单入口 `style.css` |

## 验证

- `npm run build`：产物无 `.umm\:` 规则；`webui-bridge` chunk 由 109KB → 91KB（双构建去重）。
- 视觉：6 个 options tab + popup 截图（`.um.agents/tmp/shots/noprefix-*.png`）。
- `npm run test:unit` 全量、options/popup e2e、`ds:check` 等静态门禁全绿。
