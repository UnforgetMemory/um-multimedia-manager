# ADR-071: 探针 `ui-toast.mjs` 拆分（622 行 → lab + 2 条探针）+ 断言总量重新计数

- **日期**: 2026-12-01
- **状态**: Accepted（`ui-toast` 622 → **196** 行；新增 `ui-toast-actions` 316 行 + `helpers/toast-lab` 150 行；探针 25 → **26**，断言 1079 → **1081**）
- **前置**: ADR-067（同一手法的首次落地：`ui-states` 拆分 + `.mjs` 纳入 `size:check`）、ADR-026 需求 9
- **范围**: `apps/web/tests/probes/{ui-toast,ui-toast-actions}.mjs`、`probes/helpers/toast-lab.mjs`、`packages/web-ui/{README,QUALITY}.md`、`AGENTS.md`、`.github/workflows/ci.yml`、`apps/extension/scripts/check-file-size.cjs`

## 背景

ADR-067 把 `.mjs` 纳入 `size:check` 时，登记了 4 个存量探针（只可下降）。本轮清掉第一个：
`ui-toast.mjs` **622 行 > 600**，是清单里最小的一个，也是最容易安全拆的（它的 setup 与 `read()` 已被两条断言线共用）。

## 决策

### D1 机制下沉到 `helpers/toast-lab.mjs`，断言留在各自探针

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `helpers/toast-lab.mjs` | 150 | 浏览器 / 挂载 Toaster / `push()` / `read()`（几何 + 对比度 + ARIA 快照）/ `clearToasts()` / `checkNoConsoleErrors()` |
| `ui-toast.mjs` | **196** | 核心语义：同屏上限（顶掉最旧）、容器不套 `aria-live`、每条 `role`/`aria-live` 与 tone 对应、几何与文案、悬停暂停、关闭钮、深色与强制色 |
| `ui-toast-actions.mjs` | 316 | 行动按钮（撤销）、同帧双击只执行一次、sticky 免淘汰、暂停/恢复的引用计数与「剩余时间」、浮层深度联动、堆叠与 320px 窄屏几何 |

切分按**语义**而不是按行数：第一条守「提示本身是否合规」，第二条守「提示上的操作与暂停机制是否可靠」。
`read()` 里那段 60 行的颜色合成/对比度计算只留一份 —— 两条探针看到的是同一套度量。

### D2 断言总量重新计数（1079 → 1081），README/QUALITY/AGENTS/CI 四处同步

拆分会让「每个探针的断言数」重排；`template-consistency.spec` 的判据是
「文档表行集合 == 磁盘探针文件集合」且「逐行之和 == 文档总数」，所以四处必须一起改。

### D3 刻意不做

- **不**把 `read()` 再拆成「ARIA 快照 / 几何快照」两函数：19 个断言都同时读两者，拆开只会制造两次 `page.evaluate` 往返。
- **不**顺手改任何判据/阈值：本轮只搬代码（`1079 → 1081` 的增量来自**恢复被切丢的一条断言**，见下）。
- **不**把 `ui-surfaces`（859）/ `ui-input`（724）/ `ui-overlay`（680）一起拆：先让「同一手法」在一个文件上再验证一次，剩下的下轮做。

## 拆分过程中真实踩到的 4 个坑

1. **相对路径又深了一层**：`helpers/toast-lab.mjs` 里的 `WEB_UI` / `SHOTS` 少退一级 →
   `Failed to fetch dynamically imported module: .../apps/packages/web-ui/src/toast/Toaster.vue`（与 ADR-067 第 1 坑同类，
   **说明这类错误会在每次拆文件时重演，应写进 checklist**）；
2. **`push` / `read` 没导出**：机制下沉了但两条探针拿不到 → `ReferenceError: push is not defined`；
3. **尾部残留**：`consoleErrors` / `passes` / `failures` / `browser.close()` 属于 lab，探针尾必须改成
   `checkNoConsoleErrors(); reporter.finish(); await browser.close(); process.exit(...)`；
4. **`lint --deny-warnings` 抓到 3 条未用变量**：`WEB_UI`（`ui-toast`）、`SHOTS`（`ui-toast-actions`）多余导入 +
   `const mounted` 未使用（lab 里只用于挂载副作用）。

## 一个被自己抓回来的真问题

第 4 坑的「顺手改名」暴露了更严重的事：为了消掉 `mounted` 这个未用变量，我把它改成 `mountedMax` 之后才发现 ——
**`check(mounted.max === 5, 'toast.max-export')` 这行在切片时根本没进 lab**（原文件第 57 行落在 1..56 与 59..146 两段之间）。
也就是说拆分后**少了一条契约断言**：「同屏上限 = 5」是 README/QUALITY 明文写的导出契约。

修法：在 lab 里恢复该断言（两条探针各验一次），并保留注释解释「为什么它属于 lab」。断言总量因此
从 1079 变成 **1081**（ui-toast 29 / ui-toast-actions 25）。

> 教训：**拆文件后必须核对断言总数**，而不是只看「全绿」。绿 ≠ 没丢东西。

## 验证

| 项 | 结果 |
| --- | --- |
| 探针（串行，用于计数） | ✅ **26/26 通过**，断言 **1081** |
| 探针（`--jobs 3`） | 见当轮收口 |
| `size:check` | ✅ `PASS（≤600 行；基线存量 3 项待清零）`（`ui-toast.mjs` 已从基线移除） |
| `template-consistency.spec` | ✅ 13 passed（探针行集合 == 磁盘文件 + 逐行之和 == 总数） |
| `lint`（`--deny-warnings`） | ✅ 0 warnings（消掉 3 条） |
| 全量 | 见当轮收口 |

## 风险与剩余

1. 基线还剩 3 项：`ui-surfaces` 859 / `ui-input` 724 / `ui-overlay` 680。它们各自最该按「语义」切，而不是按 600 行硬切。
2. 本次的 4 个坑里有 3 个与 ADR-067 完全同型（路径深一层、漏导出、尾部残留）。
   **应当把「拆探针 checklist」写进 `QUALITY.md`**，否则第三次还会踩。
3. 断言总数仍是「各探针自报 passes 之和」；本轮证明了它**能抓到丢断言**（1079 → 1081 就是证据），值得保留。
