# ADR-067: 探针 `ui-states.mjs` 拆分（1499 行 → 4 个探针）+ `size:check` 纳入 `.mjs`

- **日期**: 2026-12-01
- **状态**: Accepted（`ui-states.mjs` 1500 → **477 行**；探针 22 → **25**；断言 1072 → **1079**；`size:check` 扫 `.mjs`）
- **前置**: ADR-026（门禁体系 / 需求 9「禁止大型单一文件」）、ADR-042（探针套件）
- **范围**: `apps/web/tests/probes/{ui-states,ui-contrast-text,ui-overlay-toast,ui-exports-sync}.mjs`（新 3 个）、`probes/helpers/{lab,report}.mjs`（新）、`apps/extension/scripts/check-file-size.cjs`、`packages/web-ui/{README,QUALITY}.md`、`AGENTS.md`

## 背景

第 30 轮认证时记录了一个反常事实：`ui-states.mjs` **1499 行 / 57 KB / 单探针 37–49s**，
是唯一超出 QUALITY「单探针 >20s 需说明」的例外，也是探针里唯一的千行文件。

追根因时发现更严重的问题：**`.mjs` 根本不在 `size:check` 的扫描扩展名里**（`SCAN_EXT = {'.ts','.js','.vue'}`）。
也就是说，这一个 1500 行的 God 文件从来没有任何门禁看得见它 —— 尺寸契约（≤600 行）对它完全失效。
`ui-surfaces.mjs`(859) / `ui-input.mjs`(724) / `ui-overlay.mjs`(680) / `ui-toast.mjs`(623) 同理。

## 决策

### D1 `size:check` 纳入 `.mjs`，存量走既有棘轮

`SCAN_EXT` 增加 `.mjs`；4 个存量违规登记进 `RATCHET`（键的形式是 `path.relative(apps/extension, file)`
即 `../web/tests/…`，**不是** `SCAN_DIRS` 里的 `../../…` 形式 —— 第一版写错键，守卫报「已达标请移除」，
属于棘轮自身的可用性坑，已在注释里写明）。

### D2 `ui-states.mjs` 按「共享 setup / 断言主题」拆成 4 个探针

| 文件 | 行数 | 负责 |
| --- | --- | --- |
| `helpers/report.mjs` | 34 | `createReporter()`：`check()` 收集 + 收口（断言总数可信的前提是只有一份实现） |
| `helpers/lab.mjs` | 439 | 浏览器 / 画廊导航 / `#ui-probe` 挂载 / 页内工具（`__snap` `__parse` `__contrast` …） |
| `ui-states.mjs` | **477** | A UA 默认样式 · B focus 环 · C 状态矩阵 · F UiKbd（light+dark） |
| `ui-contrast-text.mjs` | 68 | D 文本对比度（WCAG 4.5/3.0，light+dark） |
| `ui-overlay-toast.mjs` | 504 | E Dialog/Drawer 焦点 · F Toaster · G 新原语（Checkbox/Skeleton/Nav/Table） |
| `ui-exports-sync.mjs` | 78 | 静态：index 导出数 / README 计数与 API 表 / 画廊演示覆盖 / 公开类型 |

- 代码是**按行区间整块搬移**（用脚本切片，逐段粘贴），逻辑零改写 —— 只有模块边界的 import/export 是新写的；
- `ui-exports-sync.mjs` **不 import `lab.mjs`**：它只读文件系统，不该为此启动 Chromium（0.23s 完成）；
- 每个浏览器探针各自 `probe.mount` 断言（原 1 次 → 3 次），因此断言总数 1072 → **1079**
  （+2 来自额外两次挂载，+5 是原 `ui-states` 尾部 meta 检查本就不在 1072 的统计里 —— 本轮重新计数，以 1079 为准）。

### D3 刻意不做

- **不**把 4 个存量探针（859/724/680/623 行）也一起拆：它们各自通过；本轮优先消除「门禁看不见 `.mjs`」这个系统性漏洞，存量进棘轮后只可下降。
- **不**改任何断言的判据/阈值：拆分只搬代码，不改语义；探针改动一旦同时改判据，红绿就说明不了问题。
- **不**为了「行数好看」把共享件再切碎：`lab.mjs` 439 行是「一套 setup 一个文件」，继续切只会制造不必要的间接层。

## 验证

| 项 | 结果 |
| --- | --- |
| 探针全量（`--jobs 3`） | ✅ **25/25 通过**，wall **73.6s**（拆分前 22 条 / 85.6s） |
| 探针全量（串行，用于数断言） | ✅ 25/25，wall 229.4s，**断言 1079**（25 条 summary 求和） |
| `ui-states` 单条耗时 | 47.6s → **37.5s**（其余三条：contrast ~10s、overlay-toast ~21s、exports 0.23s） |
| `size:check` | ✅ `PASS（≤600 行；基线存量 4 项待清零）`；`.mjs` 已纳入 |
| bite | ✅ 把 `ui-states.mjs` 撑到 605 行 → `ui-states.mjs: 605 行 > 600` 点名失败 |
| `lint` / `format:check` / `doc:check` | ✅ 0 / 0 / PASS |
| 全量 | 见当轮收口（type-check / unit / 18 门禁 / gates:self-test / build / probes） |

## 排查记录（拆分过程中真实踩到的 5 个坑）

1. **相对 URL 深了一层**：`lab.mjs` 位于 `probes/helpers/`，`../../../../packages/web-ui/src` 少退一级 →
   `Failed to fetch dynamically imported module: .../apps/packages/web-ui/src/button/Button.vue`；
2. **切片漏了声明行**：从 `page.evaluate(...)` 起切，丢了上面的 `const installHelpers = () =>` → `installHelpers is not defined`；
3. **`check` 未导入**：两个新探针只导入了 `page/reporter` → `check is not defined`；
4. **尾部残留原文件的 `failures` / `browser.close()`**：`ui-exports-sync.mjs` 没有浏览器 → 两个 `ReferenceError`；
5. **棘轮键形式**：`path.relative(apps/extension, file)` 是 `../web/…`，不是 `../../apps/web/…`。

结论：**拆文件的风险几乎全在边界上**（路径、声明、导入、尾部残留），业务断言本身很少出错——这正好解释了为什么
「按行区间整块搬移」是正确策略，而"顺手改逻辑"是危险策略。

## 风险与剩余

1. 4 个存量探针仍在基线里（`ui-surfaces` 859 行最大）；下次拆任何一个都要同步删基线项，否则 `size:check` 会因「已达标」变红。
2. 断言总数 1079 是「各探针自报 passes 之和」，依赖每个探针都打印 summary；若将来某个探针静默退出，求和会悄悄变小 —— 判据是「25/25 通过 + 0 重试」，断言数只作趋势参考。
3. 探针墙钟仍受并发与机器负载影响（本轮 `--jobs 3` 73.6s，串行 229.4s）；评估提速只能看墙钟，不能看 runner 的「总耗时」（那是各探针耗时之和）。
