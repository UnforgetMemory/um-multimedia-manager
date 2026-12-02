# ADR-111: Web 首屏预算收紧（300/78 → 290/76）与 Douban 体积归因

- **日期**: 2026-12-02
- **状态**: Accepted（首屏 raw 预算 300 → 290 KiB、JS gzip 78 → 76 KiB；棘轮收紧）
- **前置**: ADR-098（首屏独立预算）、ADR-084（体积棘轮）
- **范围**: `apps/web/tests/e2e/web-bundle-budget.spec.ts`

## 背景

ADR-098 把记录视图改为按需加载后，首屏实测：

- raw **283.6 KB**；
- JS gzip **72.3 KB**；
- 原预算 raw 300 / gzip 78——分别有 16.4 / 5.7 KB 余量。

余量过大会让「把代码推回入口」的小幅回退悄悄通过。

## 修法

只收紧阈值，不放宽：

| 预算            | 旧值    | 新值        | 当前实测 | 余量 |
| --------------- | ------- | ----------- | -------- | ---- |
| `initialRaw`    | 300 KiB | **290 KiB** | 283.6    | 6.4  |
| `initialJsGzip` | 78 KiB  | **76 KiB**  | 72.3     | 3.7  |

**bite**：把 `RecordsView` 改回静态 import → 首屏 raw 回到 306 KB →
`web-bundle-budget` **1 failed**；复原 **3 passed**。

## Douban 体积归因（本轮顺带测量，不改代码）

用 `wxt build --analyze` 生成 stats 后按 `renderedLength` 归因 `douban-main`（渲染量，
非最终 minify 体积；用于相对比较）：

| 模块                                       | 渲染量    |
| ------------------------------------------ | --------- |
| `@vue/runtime-vapor`                       | 227.0 KiB |
| `@vue/runtime-core`                        | 136.8 KiB |
| content i18n locales                       | 78.9 KiB  |
| DOMPurify                                  | 67.2 KiB  |
| `libraries/styles/webui-shadow.css?inline` | 45.3 KiB  |
| Douban pages（全部）                       | 508.6 KiB |

结论：

- vapor 不能全局移除——options 的 8 个 SFC 使用 `<template vapor>`；
- DOMPurify 是详情页的 XSS 边界，不做手写替代；
- 下一档可考虑「Douban 专用的 Vue 别名」或「webui-shadow CSS 外置」，但都需要
  按入口拆分构建或异步首帧预算，超出本轮范围。

## 验证

| 项                                                              | 结果        |
| --------------------------------------------------------------- | ----------- |
| `web-bundle-budget.spec`                                        | ✅ 3 passed |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §82  |

## 边界

- 这是防回退阈值，不是功能改动；
- 若未来确实需要 290–300 KB 的首屏，必须先在 ADR 说明新增依赖/功能的体积来源。
