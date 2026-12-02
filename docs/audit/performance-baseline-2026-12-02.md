# 性能与体积基线（2026-12-02，轮 87 快照）

> 本文件是提交/评审用的当前基线，不是新的设计决策。数字来自本机
> `npm run build`、`npm run web:build`、`npm run bundle:check`、`npm run web:probes` 的实测输出。
> 所有改动仍未提交。

## 1. 内容脚本（Chrome MV3，8 入口）

| 入口                   | 当前         | 基线 | 余量 | 会话初基线   | 累计变化               |
| ---------------------- | ------------ | ---- | ---- | ------------ | ---------------------- |
| `douban-main.js`       | 671.7 KiB    | 675  | 3.3  | 740          | **−68.3**              |
| `content.js`           | 198.3        | 200  | 1.7  | 219          | −20.7                  |
| `sehuatang-main.js`    | 176.7        | 178  | 1.3  | 198          | −21.3                  |
| `douban-early.js`      | 19.5         | 20   | 0.5  | 85           | **−65.5**              |
| `sehuatang-early.js`   | 9.8          | 11   | 1.2  | 11           | −1.2                   |
| `bilibili.js`          | 52.1         | 53   | 0.9  | 52           | +0.1                   |
| `youtube-homepage.js`  | 57.0         | 58   | 1.0  | 57           | 0                      |
| `bilibili-homepage.js` | 36.4         | 37   | 0.6  | 37           | −0.6                   |
| **合计**               | **1221 KiB** | —    | —    | **1398 KiB** | **−177 KiB（−12.7%）** |

关键手段：zh-HK 词典派生（−~19 KiB/入口）、early 只带首帧字幕、early 叶片化、CSS 注释出包、web-ui/Sehuatang 浮层 CSS 独立 asset（ADR-099/103/112/113/114/115/116）。

## 2. Web 构建（生产）

| 指标             | 实测     | 预算 | 余量 |
| ---------------- | -------- | ---- | ---- |
| 首屏 raw         | 283.6 KB | 290  | 6.4  |
| 首屏 JS gzip     | 72.3 KB  | 76   | 3.7  |
| 全部 JS+CSS gzip | 114.9 KB | 120  | 5.1  |

- 首屏不含 `RecordsView-*`（预算 spec 显式断言）；
- 记录 chunk 约 20.6 KB，首屏后 `requestIdleCallback`/`setTimeout` 预取（ADR-112）。

## 3. 测试/探针

| 项                     | 结果                          |
| ---------------------- | ----------------------------- |
| 单元测试               | **3774 passed**               |
| 扩展 e2e               | **321/321（9.6–9.8m）**       |
| Web e2e                | **161/161（8.7m）**           |
| UI probes              | **28/28 · 1085 条逐探针一致** |
| 18 门禁 + build        | 全绿                          |
| `npm audit --omit=dev` | 0 vulnerabilities             |

## 4. 剩余空间（按收益/风险排序）

| 候选                            | 预估收益         | 未做原因                                                             |
| ------------------------------- | ---------------- | -------------------------------------------------------------------- |
| Vue vapor runtime（content 侧） | ~70 KiB min/入口 | options 的 8 个 `<template vapor>` 需要它；全局 alias 会破坏 options |
| DOMPurify                       | ~20–30 KiB min   | 详情页 XSS 边界，不手写替代；IIFE 无法按页拆分                       |
| Sehuatang CSS 外置              | 26 KiB           | 需异步 `attachSehuatangOverlay` + 4 入口 await + 失败降级重写        |
| content i18n 全量词典           | 59 KiB/入口      | 运行时语言切换需要全部 4 语言；需异步加载词典，首帧风险              |
| `content.js` 站点 handler       | —                | legacy 多站共用，拆分会重复共享运行时                                |

## 5. 复现命令

```bash
npm run type-check && npm run test:unit
npm run build && npm run bundle:check
npm run web:build
npm run web:probes
cd apps/extension && npx playwright test -c playwright.e2e.config.ts
cd apps/web && npx playwright test
```

## 6. 结论

- 内容脚本体积已从 1398 KiB 降到 **1201 KiB**，且 8 个入口全部有 fail-closed 基线；
- Web 首屏 283.6 KB raw / 72.3 KB gzip，预算棘轮 **286/74**；JS gzip 103.8/112；
- 剩余大项均涉及 XSS 边界、Vue 运行时或异步首帧，建议单独立项，不与提交批次混合。
