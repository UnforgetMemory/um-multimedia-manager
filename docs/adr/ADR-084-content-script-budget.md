# ADR-084: 内容脚本体积棘轮 + `douban-main` 1 MiB 的归因

- **日期**: 2026-12-01
- **状态**: Accepted（新增 `npm run bundle:check`：8 个内容脚本入口基线 1671 KiB；`douban-main.js` **1010.5 KiB** 在册）
- **前置**: ADR-038（web bundle 预算）、ADR-067（`.mjs` 纳入 size 门禁）
- **范围**: `apps/extension/scripts/check-bundle-budget.mjs`（新）、`apps/extension/package.json`、`package.json`、`.github/workflows/ci.yml`

## 背景：注入到每个豆瓣页面的 1 MiB

构建产物实测：

| 入口 | 体积 |
| --- | --- |
| **`content-scripts/douban-main.js`** | **1,034,799 B（1010.5 KiB）** |
| `content-scripts/content.js` | 218.7 KiB |
| `content-scripts/sehuatang-main.js` | 201.3 KiB |
| `content-scripts/douban-early.js` | 85.0 KiB |
| 其余 4 个 | 10–57 KiB |

`douban-main` 注入**每一个**豆瓣页面（电影/图书/音乐/人物/豆列/游戏/搜索共 12 类 URL）。
它比同类入口大 5 倍，而此前**没有任何守卫**看着它——`size:check` 只管源码行数，`web-bundle-budget` 只管 web 应用。

### 归因：不是「页面太多」，是 CSS 进 bundle

| 假设 | 实测 | 结论 |
| --- | --- | --- |
| 32 个页面各自太大 | 摘掉 `genre` 页面注册并重建：1010.5 → 1006.9 KiB（**−3.6 KiB**） | ✗ 页面只占零头 |
| 内容脚本有代码分割，动态 import 按需加载 | 产物里 `chrome.runtime.getURL` / `chunks/` / `import(` 计数**全为 0** | ✗ content script 走 IIFE，**全部内联** |
| `css-map.ts` 的 `?raw` 静态导入 | **49 个 `?raw` 导入 = 268,011 B 源 CSS** 全部作为字符串字面量进 bundle | ✓ 主因 |

也就是说：一次豆瓣详情页访问，要解析 **268 KB 的 CSS 文本**（其它 30 多个页面的样式）+ 全部页面模板，
而实际只需要 `static-tokens / design-tokens / theme / breakpoints / page-layout / base` 六个共享块 + `detail`/`interest` 两个页面块（≈60 KB）。

## 决策

### D1 先钉住，再搬移

新增 `npm run bundle:check`（`apps/extension/scripts/check-bundle-budget.mjs`）：

- 读 `dist/chrome-mv3/content-scripts/*.js` 的实际字节数，与 `BASELINE` 比较（向上取整到 KiB，**零余量**）；
- 超出即退出码 1，并在错误里说明「内容脚本注入第三方页面，体积直接影响宿主解析时间」；
- 基线**只可下调**；CI 接线在 `Extension E2E (smoke)` job 的 `npm run build` 之后（那里本来就有构建产物）。

### D2 为什么不在本轮直接搬

真正减小体积只有一条路：把 CSS 从 bundle 里**移出去**（`web_accessible_resources` + `fetch(chrome.runtime.getURL(...))`，
或构建期 emit 成独立 `.css` 资源）。它需要同时改：

1. `css-map.ts`（49 个 `?raw` → 资源清单）；
2. `css-composer` 与 `mount-plan`（`composeCss()` 目前是**同步**函数，在 `mount-plan.ts:57` 被直接调用）；
3. `wxt.config.ts` 的 `web_accessible_resources` 与 paths 修整；
4. 所有依赖「样式在 document_start 就可写」的时序假设（首帧防白闪）。

这是 2–3 轮的改动，且要重跑全量扩展 e2e（76 specs / 320 用例）。**先把基线钉住**，搬迁时才有可验证的目标。

## 验证

| 项 | 结果 |
| --- | --- |
| `bundle:check` | ✅ 8 个入口全在基线内（共 1671 KiB） |
| bite（给构建产物追加 40 KB） | ✅ 退出码 **1**，`douban-main.js 1049.6 KiB（+38.6 KiB 超基线）` |
| bite（源码里加 40 KiB 但被 tree-shake） | ⚠️ 未超基线——**证明了守卫读的是产物而不是源码**，也说明自证必须走产物 |
| CI | ✅ 接线在 smoke job 的 build 之后 |
| 全量（type-check / unit / 18 门禁 / build / web:build / 探针） | 见当轮收口 |

## 风险与剩余

1. **基线是「现状」不是「目标」**：1010.5 KiB 依然过大。真正的修复是 ADR D2 里的搬迁，仍待做。
2. 基线留了 0 余量（向上取整到 KiB）：任何真实的体积增长都会立刻红。若某次改动确实需要更多体积，
   必须在本 ADR 追加一段「为什么值得」再上调——这是刻意让体积增长**需要解释**。
3. 守卫只看 `content-scripts/`，不看 `background.js`（91 KiB）与 `assets/*.css`（84.7 KiB）。
   它们不注入第三方页面，代价模型不同。
4. `douban-early.js`（85 KiB）是 `document_start` 注入的，理论上对首帧影响更大；它的体积来源未归因，下一轮可单独看。
