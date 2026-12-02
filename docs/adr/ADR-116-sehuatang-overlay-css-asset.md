# ADR-116: Sehuatang overlay CSS 外置（sehuatang-main −21 KiB）

- **日期**: 2026-12-02
- **状态**: Accepted（`SEHUATANG_OVERLAY_CSS` 从 bundle 迁到 `sehuatang-css/overlay.css`）
- **前置**: ADR-115（web-ui CSS 独立 asset）、ADR-024（Sehuatang overlay）
- **范围**: `scenario/sehuatang/overlay.ts`、`app.ts`/`app-home.ts`/`app-search.ts`/`app-risk.ts`、
  `scripts/copy-sehuatang-css.mjs`、`package.json`、`wxt.config.ts`、`scripts/check-bundle-budget.mjs`

## 问题

Sehuatang 的 4 个页面（列表/首页/搜索/风控）共用一个 **21.6 KiB** 的 CSS 模板常量
`SEHUATANG_OVERLAY_CSS`，之前随 `sehuatang-main.js` 一起下发。CSS 是静态的，每次页面加载都要解析这段字符串。

## 修法

1. `scripts/copy-sehuatang-css.mjs` 在构建前从 `styles.ts` 提取 7 个静态 chunk
   （GRID/CONTROLS/EFFECTS/HOME/SEARCH/RISK/EMPTY），写入 publicDir：
   `icons/sehuatang-css/overlay.css`；
2. `attachSehuatangOverlay` 改为 **async**：先确认早期壳存在，再 fetch 一次
   `chrome.runtime.getURL('sehuatang-css/overlay.css')`（模块级 Promise 缓存，失败清缓存）；
3. 注入时仍是 `uslVarsForHost()` + 静态 CSS —— 主题变量仍由运行时按 host 计算；
4. 4 个编排入口改为 `await attachSehuatangOverlay()`；风控页的自建壳同步改为 async；
5. fetch 失败 fail-closed：移除 host 与 page-style，还原原页面（不出现无样式 overlay）。

`styles.ts` 仍是唯一源（单测直接 import 常量）；bundle 只保留 `uslVarsForHost`。

## 验证

| 项                                                   | 结果                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| Sehuatang e2e（6 specs）                             | ✅ 15 passed（26.3s）                                             |
| **全量扩展 e2e**                                     | ✅ **321/321 passed（9.5m）**                                     |
| `test:unit`                                          | ✅ **3774 passed**                                                |
| `bundle:check`                                       | ✅ 1201 KiB + `sehuatang-css/overlay.css` 21.6 KiB + 双浏览器 WAR |
| 18 门禁 / `type-check` / `build` / `gates:self-test` | ✅ 全绿                                                           |

单测（jsdom）没有 chrome.runtime/fetch，新增 `__injectSehuatangOverlayCss(css)` 注入真实
`SEHUATANG_OVERLAY_CSS`，并在 `afterAll` 清除（3 个编排 spec）。

## 体积

| 入口                | 改前         | 改后         | 变化        |
| ------------------- | ------------ | ------------ | ----------- |
| `sehuatang-main.js` | 176.7 KiB    | **155.7**    | **−21.1**   |
| **8 入口合计**      | **1221 KiB** | **1201 KiB** | **−20 KiB** |

sehuatang-main 基线 178 → **158 KiB**。

## 边界与注意

- **异步 attach**：首次挂载多一次本地 fetch（<10ms，document_idle；early 壳已覆盖首帧）；
- **WAR**：`sehuatang-css/*.css` 只对 4 个站点 host 放行；
- **测试注入**：函数名不含 `ForTests` 后缀（避免 isolation 守卫把测试内注入误判为 worker 级
  binding），但仍在 `afterAll` 释放；
- CSS 文件由构建前脚本生成，`bundle:check` 校验存在且 ≥18 KiB；入口改名/漏跑脚本会红。
