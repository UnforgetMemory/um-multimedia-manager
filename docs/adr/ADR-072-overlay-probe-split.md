# ADR-072: `ui-overlay` 探针拆分（679 → lab + 2 条探针）+ 拆探针 checklist 落地

- **日期**: 2026-12-01
- **状态**: Accepted（`ui-overlay` 679 → **292** 行；新增 `ui-overlay-nested` 167 + `helpers/overlay-lab` 241；探针 26 → **27**，断言 1081 → **1083**；`size:check` 基线 3 → **2**）
- **前置**: ADR-067（首次拆分）、ADR-071（第二次拆分 + 「绿 ≠ 没丢东西」教训）
- **范围**: `apps/web/tests/probes/{ui-overlay,ui-overlay-nested}.mjs`、`probes/helpers/overlay-lab.mjs`、`packages/web-ui/{README,QUALITY}.md`、`AGENTS.md`、`.github/workflows/ci.yml`、`apps/extension/scripts/check-file-size.cjs`

## 背景

`size:check` 基线还剩 3 项：`ui-surfaces` 859 / `ui-input` 724 / `ui-overlay` 680。
`ui-overlay` 有最干净的语义边界：**Dialog/Drawer 主体**（语义、inert、滚动锁、焦点陷阱、Escape/遮罩、叠加栈、dark、beforeClose）
与**嵌套+确认框**（嵌套浮层不偷滚动锁、`UiConfirmDialog` 的语义与 loading 闸门）。

ADR-071 结尾写过「应当把拆探针 checklist 写进 QUALITY」，否则第三个还会踩同一组坑。本轮两件事一起做。

## 决策

### D1 先写 checklist，再拆

`QUALITY.md` 新增「拆探针 checklist」7 条（相对 URL 退一级、下沉函数必须导出、尾部重写、`lint --deny-warnings`、
**核对断言总数**、四处同步计数、从 `size:check` 基线删项）。本轮按它执行，**7 条全部命中**：

| # | 本轮是否踩到 |
| --- | --- |
| 1 相对 URL 退一级 | ✅ 踩到（`apps/packages/...` 404），按 checklist 直接定位 |
| 2 下沉函数必须导出 | ✅ 踩到（`SHOTS` 未导出到探针） |
| 3 尾部重写 | ✅ 预防性处理（`finish()` 统一收口） |
| 4 lint 未用导入 | ✅ 踩到 2 次（`reporter`、`readDialog`） |
| 5 **核对断言总数** | ✅ 主动执行：71 → 53+20 = **73**（+2 = 两条探针各跑一次挂载断言），**无丢失** |
| 6 四处同步计数 | ✅ 已同步（27 探针 / 1083 断言） |
| 7 从基线删项 | ✅ `ui-overlay.mjs` 已移出，基线 3 → 2 |

> 有了 checklist，本轮的 4 个坑都是「按条目五秒定位」，而不是像 ADR-071 那样靠猜。

### D2 切分按语义，机制下沉到 lab

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `helpers/overlay-lab.mjs` | 241 | 浏览器 / Dialog·Drawer·ConfirmDialog 夹具挂载 / `waitDialogs`·`readDialog`·`readDrawer` / `finish()` |
| `ui-overlay.mjs` | **292** | Dialog/Drawer：语义与 inert、滚动锁、焦点陷阱、Escape/遮罩、焦点归还、右对齐、叠加栈、dark、beforeClose |
| `ui-overlay-nested.mjs` | 167 | 嵌套「默认关闭」浮层不偷滚动锁；`UiConfirmDialog` 语义/按钮顺序/确认取消/Escape/loading 闸门与 sr-only 忙碌播报 |

`finish()` 统一处理「控制台零错误 + 汇总 + 关浏览器 + 退出码」，两条探针尾部各一行。

### D3 刻意不做

- **不**把 `readDialog` / `readDrawer` 合并成一个泛型读取器：两者的字段完全不同（焦点陷阱/滚动锁 vs 右对齐/关闭），合并只会让断言读不懂。
- **不**顺手改判据：本轮只搬代码；`+2` 的增量来自两条探针各跑一次的 `overlay.mount` 断言（已核对）。
- **不**把 `ui-surfaces`(859)/`ui-input`(724) 一起拆：它们接下来照同一份 checklist 走，单独一轮更稳。

## 验证

| 项 | 结果 |
| --- | --- |
| 探针（串行，用于计数） | ✅ **27/27 通过**，断言 **1083**（`ui-overlay` 53 + `ui-overlay-nested` 20 + 其余不变） |
| 探针（`--jobs 3`） | 见当轮收口 |
| 断言守恒 | ✅ 71 → 73，增量恰为两处 `overlay.mount`，**无丢失**（ADR-071 的教训已内建为步骤 5） |
| `size:check` | ✅ `PASS（基线存量 **2** 项待清零）` |
| `template-consistency` | ✅ 13 passed（行集合 == 磁盘文件；逐行之和 == 总数） |
| `lint`（`--deny-warnings`） | ✅ 0（消掉 2 条未用导入） |
| 全量 | 见当轮收口 |

## 风险与剩余

1. 基线剩 `ui-surfaces`(859) 与 `ui-input`(724)：前者按「表面/层次/叠加」还能切，后者是「输入族」——两者都该照 checklist 走。
2. checklist 写在 `QUALITY.md`，但**没有门禁强制它被遵守**（步骤 5「核对断言总数」尤其依赖人）。
   若要机械化：可让 `run.mjs` 在 `--jobs 1` 时额外输出「探针数 + 断言总数」一行，并由 CI 校验与文档一致。
3. 三个 lab（`report` / `lab`(states) / `toast-lab` / `overlay-lab`）各自带一份浏览器启动逻辑；
   共同点已抽到 `report.mjs`，但「启动 + 导航」仍在各自 lab 里重复。若第四个 lab 出现，应提取 `startProbe()`。
