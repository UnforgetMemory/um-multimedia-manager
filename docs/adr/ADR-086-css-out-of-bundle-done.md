# ADR-086: 注入层 CSS 迁出 bundle 成功落地（`douban-main` 1010.5 → 735.9 KiB）

- **日期**: 2026-12-01
- **状态**: Accepted（`douban-main.js` **−274.6 KiB / −27%**；`douban-css/` 45 个资源文件；`bundle:check` 基线收紧到 740 KiB 并新增资源存在性断言）
- **前置**: ADR-084（体积归因 + 棘轮）、ADR-085（`?url` 尝试失败与回退，路线已写明）
- **范围**: `apps/extension/src/scenario/douban/{css-assets.ts（新）, css-composer.ts, mount-plan.ts, mount-factory.ts}`、`css-map.ts`（删）、`scripts/copy-douban-css.mjs`（新）、`scripts/check-bundle-budget.mjs`、`wxt.config.ts`、`package.json`、`tests/unit/douban-css-assets.spec.ts`（新）、`tests/unit/douban-css-composer.spec.ts`

> **2026-12-01 审查更正（见 ADR-090）**：D1 的「build 后复制」会被 `wxt zip`、release 的直接
> `wxt build`、Firefox 与 `dev:build` 绕过，实测 Chrome 商店包内 **0 个 CSS**。现已改为**构建前同步到
> WXT `publicDir`**，并接入全部构建入口；`bundle:check` 同时补上入口存在性与 CSS 逐名校验。
> 下文保留为历史记录，D1 以本更正为准。

## 结果

| 项 | 改造前 | 改造后 |
| --- | --- | --- |
| `content-scripts/douban-main.js` | **1,010.5 KiB** | **735.9 KiB（−274.6 KiB / −27%）** |
| 注入层 CSS | 内联在 JS 里 | `dist/chrome-mv3/douban-css/*.css` ×45（275 KiB，按页取 6–8 块） |
| 8 个内容脚本合计 | 1671 KiB | **1396 KiB** |
| `bundle:check` 基线 | `douban-main` 1011 KiB | **740 KiB**（棘轮收紧）+ `douban-css ≥45` 个 |

## 决策

### D1 资源路径必须由构建期显式产出

ADR-085 证明了 Vite 的 `?url` 在 content script 里不可靠（emit 成 `content-scripts/<entry><N>.css`，
bundle 内无可解析引用）。本轮改为：

- `scripts/copy-douban-css.mjs` 在 `wxt build` 之后把 45 个 `styles/*.css` + `tokens.static.css`
  复制到 `dist/chrome-mv3/douban-css/`；
- `build` = `wxt build && node scripts/fix-paths.js && node scripts/copy-douban-css.mjs`；
- `manifest.web_accessible_resources` 放行 `douban-css/*.css`，**只对 5 个豆瓣 host**；
- 运行时 `chrome.runtime.getURL('douban-css/<name>.css')` —— 路径完全可预测。

### D2 加载失败必须可观测（ADR-085 的教训变成代码）

```ts
loadCssChunk(name) → string | null        // 失败 null + warnLog
loadCssChunks(names) → { chunks, missing } // 缺口回传给调用方
composeStylesForPageLazy(..., { onMissing }) // 聚合告警
```

真正的验收不在控制台，而在 e2e：`x137` 断言 `.umm-detail-root` 的 computed `max-width`
（值来自 `base.css` + `detail.css`）与 `--umm-page-scale`——样式没到页面就红。
新增 `douban-css-assets.spec.ts` 用**真实调用**钉住缓存/缺口/路径三条语义。

### D3 退役 `css-map.ts`

它只剩「45 个 `?raw` 静态导入 + 名字表」的身份，名字表已由 `css-assets.ts` 的 `CSS_CHUNK_NAMES` 承担。
删除后 `douban-css-composer.spec.ts` 改为解析 `CSS_CHUNK_NAMES`——登记表从此是**纯名字数组**，
再也不会有人不小心又把它 import 回来。

## 验证

| 项 | 结果 |
| --- | --- |
| `x137`（详情页 density，读 computed 值） | ✅ 通过 → 样式真的进页面 |
| 浮层 e2e（x137 + x27b 多页面 + x101 locale） | ✅ **18 passed（29.5s）** |
| 单元测试 | ✅ **3747 passed**（新增 `douban-css-assets` 4 例：登记表/路径/缓存/缺口） |
| bite A：删一个 CSS 资源 | ✅ 退出码 1 · `douban-css/ 资源 44 个（基线 ≥45）` |
| bite B：`douban-main` 涨到 1126.5 KiB | ✅ 退出码 1 · `+386.5 KiB 超基线` |
| 18 门禁 / `build` / `bundle:check` | ✅ 全绿 |

## 门禁在本轮教了我什么

首轮 battery 有 5 道红，全部是真实约束而非误报：

| 门禁 | 报什么 | 处理 |
| --- | --- | --- |
| `console:check` | 新增 2 处 `console.warn` 超基线 | 改用 `warnLog`（logger） |
| `cjk:check` | 新文件带裸中文（`css-assets.ts`、`mount-factory.ts`） | 告警报文改英文 |
| `orphan:check` | `css-assets.ts` 无测试引用 | 写**真实调用**的单测（顺带覆盖缓存/缺口语义） |
| `format:check` / unit 的 format-wrapper | 手写脚本未格式化 | `oxfmt` |

## 风险与剩余

1. **首帧样式晚 1 帧**：45 个资源按页 fetch（本地扩展文件，通常 <5ms），但理论上有「壳已显示、页面样式未到」的窗口。
   本轮 e2e 没有捕捉到可见问题；若要彻底消除，可把 6 个共享块在 `document_start` 预取（`douban-early` 已注入壳样式）。
2. `sehuatang-main.js`（201.3 KiB）的样式是 TS 模板常量，不在本次范围；同样思路可评估。
3. 45 个资源文件让 package 多了 275 KiB 的**磁盘**占用（换取每个页面少解析 ~200 KiB 的 JS）。
   商店包体总大小未变——只是从「每次解析」变成「按需读取」。
