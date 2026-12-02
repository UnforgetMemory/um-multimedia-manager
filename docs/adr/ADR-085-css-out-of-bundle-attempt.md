# ADR-085: 注入层 CSS 搬出 bundle —— 尝试、实测收益与回退（待重做）

- **日期**: 2026-12-01
- **状态**: **Reverted（本轮的实现已完整回退）**，但留下可复用的实测与失败边界；ADR-084 的体积棘轮保持生效
- **前置**: ADR-084（内容脚本体积棘轮 + 归因：268 KB CSS 全量内联）
- **范围**: 本轮改动已全部回退；结论写入本文与 `.um.agents/memory/gotchas.local.md`

## 目标

把 `douban-main.js` 里 **268 KB 的 CSS 文本**（`css-map.ts` 的 49 个 `?raw`）搬成资源文件，按需 `fetch`，
预期 content script 从 **1010.5 KiB** 降到 ~740 KiB。

## 实测收益：确实拿到了

用 `?url` + 运行时 `fetch(chrome.runtime.getURL(url))` + 异步 `composeCss` 跑通编译后：

| 指标 | 改造前 | 改造后 |
| --- | --- | --- |
| `content-scripts/douban-main.js` | **1,010.5 KiB** | **743.6 KiB（−266.9 KiB / −26%）** |
| 新增资源文件 | — | `content-scripts/douban-main*.css` × **50**（合计约 262 KiB） |

**收益是真的**：JS 不再内联 268 KB 文本，样式改为按页取 6–8 块（≈60 KB）。

## 但运行时不成立：两个 blocker

1. **WXT 的 `?url` 在 content script 里不产出 `assets/` 下的资源**，而是按 import 顺序 emit 成
   `content-scripts/douban-main<N>.css`（无 hash 的 50 个文件）。我在产物里搜 `content-scripts/*.css` 的引用：**0 处** ——
   也就是说 bundle 里拿到的 URL 字符串无法用 `chrome.runtime.getURL()` 正确解析（相对路径被当成了 `content-scripts/` 下的另外一层）。
2. 先放行 `assets/*.css`、再放行 `content-scripts/*.css` 到 `web_accessible_resources`，**均未解决问题** ——
   说明失败点在 URL 生成而非权限。

证据是 e2e 而不是我的判断：`x137-douban-overlay-density.spec.ts` 断言 `.umm-detail-root` 的 computed `max-width`
（值来自 `base.css` + `detail.css`），改造后读到的是 `--umm-page-scale: ""` —— **样式完全没进去**。

### 最值得记住的一条

我的加载器按「少一块 CSS 也要把 overlay 挂起来」设计，**吞掉了 fetch 异常**（只 `console.warn`）。
于是失败表现为「页面能挂、样式全丢」——如果只跑类型检查与构建，这次改造看起来是成功的（体积确实降了 26%）。
**错误吞噬必须有对应的断言**，否则静默降级就是最贵的假绿。

## 回退内容

`css-assets.ts`（删）、`css-composer` 的 lazy 版本、`mount-plan` 的异步签名、`mount-factory` 的接线、
`wxt.config.ts` 的 `web_accessible_resources`、以及单测里的 `composeCss: async` 全部还原。
回退后：`x137` 通过、`douban-main.js` 回到 1010.5 KiB、`bundle:check` 基线内。

## 下一轮的做法（已探明的路线）

1. **不要依赖 Vite `?url` 给 content script 的资源命名**：改为构建期显式产出——
   用脚本把 `styles/*.css` 复制到 `public/douban-css/`（WXT 的 `publicDir` 会原样进 dist），
   运行时统一用 `chrome.runtime.getURL('douban-css/<name>.css')`。
2. `web_accessible_resources` 放行 `douban-css/*.css`（只在 5 个豆瓣 host 上）。
3. `composeCss` 改异步的改法（`mount-plan` 的 `await plan.composeCss()`）本轮已验证可行，可原样复用。
4. **先给加载器加断言再替换**：新 spec 断言「compose 后 `--umm-page-scale` 非空、且 chunk 数 == preset 数」，
   再做替换——把静默降级变成红。
5. 完成后把 `bundle:check` 的基线从 1011 KiB 下调到 750 KiB（棘轮只可下调）。

## 风险与剩余

- 50 个 CSS 资源文件 + `fetch` 会带来「首帧无样式」窗口。当前 `douban-early` 已注入壳样式，但页面级样式会晚 ~1 帧；
  搬迁时必须用 e2e 量一次首帧是否有可见闪烁（可用 `content-visibility` 或先注入共享 6 块再补页面块）。
- 本轮没有触碰 `sehuatang-main.js`（201.3 KiB，样式是 TS 模板常量而非 `?raw`），它的体积来源尚未归因。
