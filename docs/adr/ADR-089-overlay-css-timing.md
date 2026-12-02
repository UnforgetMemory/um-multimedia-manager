# ADR-089: 注入层样式就绪延迟量化（8 个 chunk 交付窗口 2–3ms）

- **日期**: 2026-12-01
- **状态**: Accepted（新增 `x138-douban-overlay-css-timing.spec.ts`；4 次实测交付窗口 **2–3ms**，远低于一帧 16.7ms）
- **前置**: ADR-086（CSS 迁出 bundle，记下「晚 ~1 帧」风险）、ADR-088（只取 8 个 chunk 的请求计数证据）
- **范围**: `apps/extension/tests/e2e/x138-douban-overlay-css-timing.spec.ts`、`packages/web-ui/QUALITY.md`、`AGENTS.md`

## 背景：给「晚 ~1 帧」一个数字

ADR-086 把 45 个 CSS chunk 迁出 bundle 时，留下一个未量化的风险：
**按需 fetch 会带来「壳已显示、页面样式未到」的一帧空窗**。

ADR-088 只证明了「取哪几个 chunk」，没有证明「多久到」。这条 spec 用测试侧时钟量三段，
不依赖页面内 `performance.mark`——content script 在**隔离世界**，它的标记不一定进入页面时间线。

## 决策：测窗口，不只看绝对时间

| 量 | 起点 → 终点 | 用途 |
| --- | --- | --- |
| `firstMs` | `page.goto` 开始 → 首个 `douban-css/*.css` 响应 | 含导航与内容脚本启动，**主要不是 CSS 成本** |
| `lastMs` | `page.goto` 开始 → 最后一个 chunk 响应 | 同上 |
| **`deliveryWindowMs`** | **首个 chunk → 最后一个 chunk** | **真正的 CSS 交付成本** |
| `stylesMs` | `page.goto` 开始 → `style[data-umm-page-css]` 带上 `--umm-page-scale` | 端到端注入完成 |

断言：

- 首/末 chunk 绝对时刻 ≤ **1500ms**（本地扩展资源，留足 CI 抖动余量）；
- **交付窗口 ≤ 100ms**（一帧 16.7ms 的 6 倍，仍远低于人眼可感的闪烁）；
- 页面级样式注入完成 ≤ **2500ms**。

## 实测（4 次）

| 次 | 首 chunk | 末 chunk | 交付窗口 | 样式就绪 |
| --- | --- | --- | --- | --- |
| 1 | 229ms | 231ms | **2ms** | 246ms |
| 2 | 273ms | 275ms | **2ms** | 327ms |
| 3 | 292ms | 295ms | **3ms** | 310ms |
| 4 | 306ms | 307ms | **1ms** | 368ms |

结论：

1. **CSS 交付本身约 1–3ms**，不是「一帧」，更不是「一个网络请求」级别——它是**本地文件读取**，不是互联网请求；
2. 246–368ms 的端到端时间里，绝大部分花在**宿主页导航 + 内容脚本启动**；
3. ADR-086 记下的首帧风险可以**降级为观察项**，不必为了「消除」它把共享块在 `document_start` 全量预取。

## 验证

| 项 | 结果 |
| --- | --- |
| `x138` | ✅ 1 passed（稳定复跑 4 次） |
| `x137` + `x138` | ✅ **2 passed（4.2s）** |
| `test:unit` / 18 门禁 / `build` / `bundle:check` | ✅ 3747 / 全绿 / 0 / 1397 KiB 基线内 |
| 文档 | QUALITY 矩阵登记 `x138`；AGENTS 扩展 e2e **77 spec / 321 用例 / ≈17 分钟**（耗时按轮 52 的 17.0min 实测更正） |

## 风险与剩余

1. 这是**fixture 页面 + 本地扩展资源**的测量；真实豆瓣页面更大、脚本更多，端到端时刻会更高，
   但 **CSS 交付窗口**主要由本地文件 I/O 决定，仍应保持在个位数毫秒量级。
2. 没有测「首次内容绘制」——`stylesMs` 只证明样式注入完成，不证明浏览器恰好在那帧绘制。
   若要测 FCP，需要 CDP 的 `Performance` 域或页面内 `PerformanceObserver`（隔离世界的限制仍在）。
3. 上限留得较松（100ms / 1500ms / 2500ms），避免慢 CI 误报；**基线**仍是 2–3ms，真正恶化一个数量级也不会立刻红。
   后续若 CI 稳定，可以把交付窗口收紧到 50ms。
