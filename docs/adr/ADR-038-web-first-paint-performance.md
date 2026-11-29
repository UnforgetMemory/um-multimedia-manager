# ADR-038: Web 首屏性能——按需代码拆分、启动取数修正与首屏外绘制成本

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「性能优化」；度量输入 = 2026-11-25 只读性能审计）
- **前置**: ADR-033（web 管理面 iOS 设计语言与体积基线）、ADR-031（media 面接口）、`packages/web-ui/QUALITY.md`（预算/几何守卫）
- **范围**: `apps/web`（Vite + Vue 3 SPA）；不改服务端契约、不改预算阈值、不引第三方依赖

## 背景（实测，2026-11-25 审计）

1. 生产构建只有 **1 个 JS chunk**（359,801 B raw / 112,717 B gzip9）+ 1 个 CSS chunk，没有任何动态 import；`GalleryView` 是 dev-only 视图却被静态引入并打进产物（`组件画廊` 等字符串在 dist 中可见）。
2. 启动取数：默认视图是电影墙，但 `bootstrap()` 总是 `/health → /api/stores → /api/records`；写 `activeStore` 又触发 store watcher → **`/api/records` 被请求两次**。
3. LCP 候选（海报）全部 `loading="lazy"`，包括首屏第一行；无 `decoding`/`fetchpriority`。图片本身**无 CLS 风险**（所有图都在 `aspect-ratio` 容器里，现代指南把 CSS 尺寸视为等效的尺寸预留）。
4. 首屏一次提交 200 张卡；海报墙/表格无 `content-visibility`/虚拟化。
5. 表格每个单元格每帧构造 `new Intl.DateTimeFormat(locale)`。

## 决策

### D1 首屏代码按需拆分（最大单笔收益）

- `GalleryView`：dev-only 视图，改为 `const GalleryView: Component = import.meta.env.DEV ? defineAsyncComponent(() => import(...)) : null` + 模板 `v-else-if="showGallery && view==='gallery'"`，生产构建**整块 tree-shake 掉**（dist 中不再有 gallery chunk）。
- `MovieDetail`、`CreateMovieDialog`、`MarksManageDialog`、`MediaFilterDialog`、`RecordDetailDialog`：改 `defineAsyncComponent`（用户动作才打开；同源 chunk，无外链）。懒挂载用 `v-if` 包住（关闭后不保留实例）。
- 结果：**首屏静态入口 JS = 93.3 KiB gzip（原 110.1，−15.3%）**；全部 chunk 之和 112.0 KiB gzip 仍 ≤ 预算 120（`web-bundle-budget.spec.ts` 语义是「产物总量」，注释已更新说明首屏口径差异）；CSS 74.2 kB raw / 13.5 gzip 不变。

### D2 启动取数正确性（不是「更快」，是「不重复」）

- `records-view.ts`（新纯模块，带单测）：`bootstrapRecordsView()` 只负责库列表 + 首库装载，**记录交给 `activeStore` watcher 唯一路径**，删掉显式第二次 `refreshRecords()`。
- `App.vue`：`/health` 总是取（顶栏健康徽标）；`/api/stores` + `/api/records` 仅在 `view === 'records'` 时取——默认电影视图的启动 HTTP 从 4 次降到 1 次。
- 守卫：`web-records-view.spec.ts` 钉住「首屏记录请求 0 次额外调用」；咬合实证（把旧 `refreshRecords()` 加回 → 1 failed，恢复 → 6 passed）。

### D3 图片优先级（LCP）

- 墙上前 4 张：`loading="eager"` + `fetchpriority="high"` + `decoding="async"`；其余：`loading="lazy"` + `decoding="async"`（**`fetchpriority=high` 与 `lazy` 永不组合**，LCP 图不 lazy）。
- 不加 `srcset/sizes`：海报是第三方热链、本地 server 无图片缩放端点（审计事实），加尺寸描述符只会误导浏览器。

### D4 首屏外绘制成本

- 墙卡 `index >= 12` 加 `.mv-card--deferred { content-visibility: auto; contain-intrinsic-size: auto 21rem; }`（**成对**出现；首屏第一屏卡片永不使用，避免延迟关键渲染）。DOM 顺序/key/选择行为不变。

### D5 微优化

- `Intl.DateTimeFormat` 按语言缓存（`records-view.ts`），消除每单元格每帧构造。
- `countActiveFilters` / 事件桥抽到 `use-media-filters.ts`，`buildHeroStats` 抽到 `media-wall-state.ts`（同时把 App.vue / MoviesView.vue 压回 ≤600 行尺寸门禁内）。

### D6 刻意不做

- **locale 懒加载**：SPA 同步 mount，等 chunk 再挂会延迟首屏；先挂再切会闪回落文案，收益（−5.4 KiB gzip）与预算口径（总和）都不划算。
- 首屏 limit 200→60 / 虚拟滚动：交互语义变化大，独立评估。
- 服务端 `stats` 改 opt-in、Table 滚动 rAF 节流、`MovieDetail` 脏检查重写：收益/风险比不足本波。

### D7 真实加载体验守卫（2026-11-25 补录）

体积/几何断言之外补 **Core Web Vitals 实测守卫** `apps/web/tests/e2e/web-cwv.spec.ts`（3 例，真实 Chromium +
生产构建 + 真 server）：

1. **启动度量**：`PerformanceObserver` 采 FCP/LCP/CLS；LCP 必须存在且 ≤2.5s、CLS ≤0.10
   （当前实测 FCP=LCP≈76–80ms、CLS=0.000；阈值含无头环境余量，拦数量级/结构性回归）；
2. **测量自证**（防假绿）：加载完成后注入 120px 位移，CLS 必须增加——否则 observer 注册失败时阈值断言
   只会空转（本轮真实踩到：`layout-shift` 不支持 `buffered`，传了会抛 `NotSupportedError` 让整个
   init script 静默终止、CLS 恒 0）；
3. **海报优先级契约**：首屏 4 张 `eager+fetchpriority=high+decoding=async`、其余 `lazy+async`、
   `index≥12` 才带 `mv-card--deferred`（ADR-038 D3/D4 的 DOM 级证明，D4 的 e2e 缺口就此补上）。

诚实边界：电影墙是页面最后一段内容，小数据集下墙的增减不移动下方元素 ⇒ CLS 结构性接近 0；
守卫真正会抓的是「未来往 hero/顶部加元素造成的位移」，而不是证明当前墙体有位移。

## 验证

| 项 | 结果 |
| --- | --- |
| `npm run type-check`（6 workspace） | ✅ exit 0 |
| `npm run web:build` | ✅ 首屏 93.3 KiB gzip / 产物总和 112.0 ≤120；CSS 13.5 ≤25 |
| `npm run size:check` | ✅ App.vue 580、MoviesView 593（≤600） |
| 目标 e2e（`web-movies` / `web-records` / `web-bundle-budget` / `web-ui-cls` + 键盘/详情） | ✅ **29 passed**（22 + 7） |
| `web-records-view.spec.ts` | ✅ 6 passed；咬合实证见 D2 |
| lint / any / naming / doc / orphan | ✅ 全绿（orphan 已把新模块纳入覆盖） |
| 全量 `web:e2e` | ✅ **148 passed（7.1m）** |
| 全量 `web:probes` | ✅ **21/21、1045 断言、0 重试**（209s） |
| 全量 `test:unit` | ✅ **3639 passed / 0 failed** |

## 风险与剩余

1. 异步 chunk 首次打开有一跳网络（1.1–11.5 KiB gzip 同源），未做 loading 占位（焦点/键盘行为已有 e2e 覆盖），慢网首开体验未测量。
2. **prod bundle 里仍有 dev-only mock 数据**（`MoviesView` 静态 import `./mock`，约 15–17 KiB raw）——下一笔最容易的收益，但需把 mock 装配改异步，本波不扩面。
3. `content-visibility` 的收益未做 e2e 断言（现有种子都 <12 卡）；按 index 条件可静态证明首屏不命中。
4. 预算阈值未动（120/400/25），也未改 CI 门禁。
