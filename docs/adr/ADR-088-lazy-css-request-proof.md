# ADR-088: 懒加载的实测证据（详情页只取 8 个 CSS chunk）+ 全量 web e2e 认证

- **日期**: 2026-12-01
- **状态**: Accepted（`x137` 新增「懒加载真的懒」断言；web e2e **160 passed**；扩展浮层 e2e 14 passed）
- **前置**: ADR-084（体积归因）、ADR-086（CSS 迁出 bundle，声称「每页只取 6–8 块」）
- **范围**: `apps/extension/tests/e2e/x137-douban-overlay-density.spec.ts`

## 背景：ADR-086 的核心收益**从未被测量**

ADR-086 把 45 个 CSS chunk 迁出 bundle，收益来自「每个页面只取自己需要的那几块」。
但那条结论是从 `css-composer` 的 preset **读源码推断**的——没有任何测试量过真实请求数。

风险很具体：如果哪天有人把 `CSS_CHUNK_NAMES` 整个预取（看起来能让「首屏更快」），
45 个 chunk 会被全部下载，页面依旧正常渲染，**体积收益静默消失**，而所有现有断言仍然是绿的。

## 决策：用请求计数把「懒」钉住

`x137`（详情页 fixture）在 context 上挂网络监听，统计 `douban-css/` 的请求：

```ts
const requestedCssChunks: string[] = [];
extContext.on('request', (request) => {
  if (request.url().includes('douban-css/')) requestedCssChunks.push(request.url());
});
…
expect(chunkRequests.length).toBeLessThanOrEqual(10);
expect(chunkRequests).toContain('base.css');
expect(chunkRequests).not.toContain('photos.css'); // 45 个里只取预设内的
```

### 实测（详情页）

```
tokens.static.css · design-tokens.css · theme.css · breakpoints.css
page-layout.css · base.css · detail.css · interest.css         ← 共 8 个
```

正好等于 preset 的 6 个共享块 + `detail` + `interest`，**其余 37 个未请求**。

### 一个必须记住的坑：Resource Timing 看不到它

第一版用 `performance.getEntriesByType('resource')` 过滤 `douban-css/`，结果是 **空数组**：
content script 对 `chrome-extension://` 的 fetch **不会**进入页面的 Resource Timing。
换成 Playwright 的 context 级 `request` 事件才拿得到。这条写进了 gotcha——
否则下一个人会以为「没请求」（或反过来以为测不到就别测了）。

## 另外：本轮跑了全量 web e2e

轮 51–52 的改动（注入层 CSS 交付、popup 布局）之后，按纪律做了 web 侧全量认证：

| 套件 | 结果 | 耗时 |
| --- | --- | --- |
| **web e2e 全量（44 spec / 160 用例）** | ✅ **160 passed** | 9.3 min |
| 扩展 e2e 全量（轮 52 已跑） | 319 passed / 1 failed（已在轮 52 修复） | 17.0 min |

web 侧 160 条全绿 → 轮 41（壳宽令牌）、轮 46（两条阶梯）、轮 48（断点归位）**没有引入回归**。

## 验证

| 项 | 结果 |
| --- | --- |
| `x137`（含新增懒加载断言） | ✅ 1 passed（2.3s） |
| 浮层 e2e（x137 + x27b） | ✅ **14 passed（31.9s）** |
| `test:unit` / 18 门禁 / `build` / `bundle:check` | ✅ 3747 / 全绿 / 0 / 1397 KiB 基线内 |

## 风险与剩余

1. 断言上限设为 10（现为 8）：给 preset 微调留余量，但**任何「全量预取」都会立刻撞线**。
2. 只验了详情页一种 preset。其余 31 个页面类型的 preset 若被改动成「共享块 + 很多页面块」，
   只要不超过 10 就不会红——这是刻意的松紧取舍（更严会让新增页面合法改动频繁误报）。
3. 没有测**首帧**（CSS 到达与 overlay 可见的先后）。ADR-086 的「晚 ~1 帧」风险仍在账上，
   若要量化需要 PerformanceObserver 的 `first-contentful-paint` 与自定义 mark 对比。
