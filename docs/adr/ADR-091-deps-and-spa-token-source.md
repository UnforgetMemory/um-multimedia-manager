# ADR-091: 修掉 umreview 的两条 High —— 依赖高危清零 + SPA 令牌单源化

- **日期**: 2026-12-02
- **状态**: Accepted（`npm audit --omit=dev` **0 漏洞**；bridge 与 style.css 单源化；on-color 对比度进单测）
- **前置**: ADR-090（umreview 全树审查，M5 依赖高危 / H1 级联覆盖）
- **范围**: `apps/extension/package.json`、`packages/contracts/package.json`、`package-lock.json`、
  `apps/extension/src/libraries/styles/{webui-bridge.css, style.css}`、`apps/extension/tests/unit/web/spa-token-bridge.spec.ts`

## D1 依赖高危清零（ADR-090 M5）

| 包         | 修复前  | 修复后      | 通告                                              |
| ---------- | ------- | ----------- | ------------------------------------------------- |
| `vue-i18n` | 11.4.12 | **11.4.24** | GHSA-83rm-6c8r-g728（`srcdoc` XSS，CVSS 7.2）     |
| `zod`      | 4.6.5   | **4.6.6**   | GHSA-mrhx-c7xc-m3w5（超限集合内存耗尽，CVSS 7.5） |

`npm audit --omit=dev`：**high 6 → 0**（total 0）。

升级只跨 patch/minor；复验：`type-check` 0、`test:unit` 全量绿、`i18n:check` 0、`build` 0、
`bundle:check` 基线内。

## D2 SPA 令牌单源化（ADR-090 H1 的根因）

### 事实

`webui-bridge.css` 的 `:root` **没有 `@layer`**，而 `style.css` 的 shadcn 别名在 `@layer base` 内。
按 Cascade Layers 规则，**无 layer 声明优先于任何 layer** —— 不看 import 顺序。
于是 bridge 覆盖了 style.css 已经写对的 11 个主题感知别名：

- `--umm-color-status-watched` 变成 wish 紫（style.css 是 `--ui-st-doing` 蓝）；
- `--success-on / --error-on / --info-on / --destructive-foreground` 在暗色被钉成白字，
  实测对比度 **1.98 / 2.82 / 2.75 / 2.82**（亮色填充 + 白字）；
- `--warning-on` 在亮色是 `--ui-ink`（近黑），对比度 **3.05**。

`spa-token-bridge.spec` 只读 `style.css`，所以一直绿。

### 修法（单源 + 主题感知）

1. **bridge 删除 11 条重复别名**：`--destructive-foreground`、`--success-on`、`--warning-on`、
   `--error-on`、`--info-on`、`--sidebar-primary-foreground`、四个 `--umm-color-status-*`、
   `--umm-color-error`。这些在 `style.css` 的 `:root` / `.dark` 里已有主题感知值。
2. **style.css 修正一行**：浅色 `--warning-on` 从 `--umm-static-neutral-1000`（黑，3.47:1）
   改为 `--umm-static-neutral-00`（白，**5.57:1**）。

### 复核（WCAG，源码解析）

| 配对                 | 亮色     | 暗色  |
| -------------------- | -------- | ----- |
| success-on / success | 5.39     | 9.77  |
| warning-on / warn    | **5.57** | 10.83 |
| error-on / danger    | 6.10     | 6.85  |
| info-on / brand      | 5.80     | 7.01  |

结论：亮色一律白字、暗色一律近黑字（`#0b0e14`），两套主题全部 ≥ 4.5:1。

## D3 让这次修复不会退回去

`spa-token-bridge.spec` 新增 2 例（源码解析，不需要浏览器）：

1. **bridge 不得重复定义主题感知别名**（11 个名单逐一断言）；
2. **on-color 在两套主题都 ≥ 4.5:1**（解析 `style.css` 的亮/暗块 + `tokens.static.css` + `theme.css`，
   用 WCAG 公式计算）。

**bite 双向验证**：

| bite                                         | 结果                                         |
| -------------------------------------------- | -------------------------------------------- |
| 浅色 `--warning-on` 改回黑                   | ✅ 红：`light --warning-on on #9a5800: 3.47` |
| bridge 重新加回 `--umm-color-status-watched` | ✅ 红：`bridge 重复定义（会压过主题翻转）`   |
| 复原                                         | ✅ 6 passed                                  |

## 验证

| 项                                                              | 结果                          |
| --------------------------------------------------------------- | ----------------------------- |
| `npm audit --omit=dev`                                          | ✅ **0 漏洞**（原 high 6）    |
| `spa-token-bridge.spec`                                         | ✅ 6 passed（+2）             |
| `ds:check`                                                      | ✅ 全绿（含对比度/密度/断点） |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §62（本轮末复跑）      |

## 剩余（ADR-090 台账）

- **H2**：CSS 缺块仍静默挂载 → `BASE_SHARED` fail-closed + 重试重新 compose；
- **M1** 焦点窗口 1600 vs 960ms；**M2** 探针只比总数；**M3** Web 过滤 `A→B→A` 竞态；
  **M4** 记录视图卸载丢状态；**M6** `Checkbox` 固定 leading；**M7** `--umm-star-font` 旁路；
- **治理**：`package:patch` 自动 commit/tag。
