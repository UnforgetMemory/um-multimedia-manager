# ADR-073 + ADR-074: 探针尺寸基线清零（`ui-input` 724 / `ui-surfaces` 858 → 全部 ≤600）

- **日期**: 2026-12-01
- **状态**: Accepted（ADR-067 登记的 4 项 `.mjs` 存量**全部清空**，`size:check` 基线 = **0**；探针 27 → **28**，断言 1083 → **1085**）
- **前置**: ADR-067（`.mjs` 纳入扫描 + 基线登记）、ADR-071（toast 拆分）、ADR-072（overlay 拆分 + checklist）
- **范围**: `apps/web/tests/probes/{ui-input,ui-surfaces,ui-surfaces-feedback}.mjs`、`probes/helpers/{input-lab,surfaces-lab}.mjs`、`packages/web-ui/{README,QUALITY}.md`、`AGENTS.md`、`.github/workflows/ci.yml`、`apps/extension/scripts/check-file-size.cjs`

## 背景与结果

ADR-067 把 `.mjs` 纳入 `size:check` 时登记了 4 个存量（只可下降）：
`ui-states`(1500) → 已在 ADR-067 拆掉；`ui-toast`(623) → ADR-071；`ui-overlay`(680) → ADR-072；
本轮清掉最后两项：**`ui-input`(724)** 与 **`ui-surfaces`(858)**。

`size:check` 现在输出：`PASS（≤600 行；基线存量 **0** 项待清零）`——
按守卫自己的注释，这意味着 **ADR-026 需求 9（禁止大型单一文件）真实达成**，不再有在册违规。

## ADR-073：`ui-input` 724 → lab 356 + 探针 377

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `helpers/input-lab.mjs` | 356 | 浏览器 / 10 个 input + 3 个 textarea 夹具挂载 / `read()` 快照 / `finish()` |
| `ui-input.mjs` | **377** | 静态契约、invalid/disabled/hover/focus-within、v-model、Textarea UA 清理与焦点环、dark、clearable、type=number、Enter 转发、aria-required |

**断言守恒**：72 → 72（单条探针，挂载断言随 lab 只跑一次），总数不变。

## ADR-074：`ui-surfaces` 858 → lab 374 + 探针 220 + 探针 289

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `helpers/surfaces-lab.mjs` | 374 | 浏览器 / 六原语夹具挂载 / `read()` 大快照（含令牌取色与对比度）/ `finish()` |
| `ui-surfaces.mjs` | **220** | **结构族**：Disclosure（键盘/ARIA/折叠）、Card 结构与类契约、Separator 方向与装饰/语义、Button `defineExpose({ focus })` |
| `ui-surfaces-feedback.mjs` | 289 | **配色族**：Alert 四 tone/role、Badge、Chip、EmptyState、SegmentedControl 指示器、dark 配色 |

**断言守恒**：72 → 16 + 58 = **74**（+2 = 两条探针各跑一次 `surfaces.mount`），核对通过。

## 拆这两项时踩到的坑（checklist 依旧有效）

1. **切片把挂载断言留在了探针里**：`ui-surfaces.mjs` 开头的 `check(mounted.mounted, 'surfaces.mount')` 已在 lab 里断言过，
   探针里那份变成 `ReferenceError: mounted is not defined` → 删重复项（checklist 步骤 5 的「增量应恰为 N」直接指出来）。
2. **`SHOTS` 两次没导出**（`ui-input` 与 `ui-surfaces-feedback` 都要截图）→ 两处 `ReferenceError: SHOTS is not defined`。
   这是 checklist 第 2 条，但**仍踩了两次**：因为「谁在探针里用了截图」需要 grep 确认，而不是凭印象。
3. **拆开后会丢掉前序的隐式等待**：`ui-surfaces-feedback` 单独跑时，分段控件指示器宽度读到 **0**
   （原来同一文件里前面有 `await page.waitForTimeout(360)` 等指示器过渡）。修法：在新探针里显式加等待并写明原因。
   **这是拆分最难预见的副作用**：跨段的隐式时序依赖会被切断。

## 验证

| 项 | 结果 |
| --- | --- |
| 探针（串行，用于计数） | ✅ **28/28 通过**，断言 **1085** |
| 探针（`--jobs 3`） | 见当轮收口 |
| `size:check` | ✅ `PASS（≤600 行；基线存量 **0** 项待清零）` |
| `template-consistency` | ✅ 13 passed（行集合 == 磁盘文件；逐行之和 == 总数） |
| `lint`（`--deny-warnings`） | ✅ 0 |
| 全量 | 见当轮收口 |

## 风险与剩余

1. **拆分≠免费**：本轮「丢掉前序隐式等待」暴露了探针内部的时间耦合。后续若再拆，应先 grep 每段前的 `waitForTimeout`
   与状态设置，把它们随断言一起搬走，或在 lab 里提供 `settle()`。
2. 28 个探针里已有 4 组 lab（`report` / `lab`(states) / `toast-lab` / `overlay-lab` / `input-lab` / `surfaces-lab`）——
   **「启动浏览器 + 导航」这段仍各写一遍**。第五个 lab 出现前应该抽 `startProbe()`。
3. 基线清零后，任何新 `.mjs` 超 600 行将**直接失败**（无豁免通道）。这是刻意选择：探针也该遵守单文件职责。
