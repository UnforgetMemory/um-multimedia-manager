# ADR-096: 兜底窗口与探针对账不再「说一套做一套」

- **日期**: 2026-12-02
- **状态**: Accepted（焦点重试覆盖完整 1600ms；断言对账改为逐探针集合 + 计数）
- **前置**: ADR-047（焦点兜底）、ADR-079（断言总数对账）、ADR-090（umreview M1/M2）
- **范围**: `packages/web-ui/src/composables/use-overlay.ts`、`apps/extension/tests/unit/web/web-focus-retry.spec.ts`、
  `apps/web/tests/probes/{run.mjs, helpers/reconcile-assertions.mjs}`、
  `apps/extension/tests/unit/web/web-probe-reconciliation.spec.ts`

## M1：焦点兜底窗口 1600ms，重试却只到 960ms

`use-overlay.ts` 定义 `FOCUS_FLOOR_MS = 1600`，注释写「100 帧 ≈ 1.6s」，但
`fallbackFocusRetry` 是 `maxAttempts: 60 × intervalMs: 16ms`，最后一次采样在约 960ms。
960–1600ms 之间焦点若丢失，窗口定时器还在，但重试已不再检查。

修法：**从窗口派生尝试次数**：

```ts
maxAttempts: Math.ceil(FOCUS_FLOOR_MS / 16), // 100 × 16 = 1600ms
```

注释同步改为「覆盖完整 FOCUS_FLOOR_MS」。测试加源码断言：`maxAttempts` 必须从
`FOCUS_FLOOR_MS` 派生，不能留下采样盲区。

**bite**：改回 `maxAttempts: 60` → 焦点用例 **1 failed**；复原绿。

## M2：断言对账只比总数，可「绿着丢断言」

ADR-079 的 `run.mjs` 只证明「实测总数 == 文档总数」，因此：

- `ui-a` 少 1 条、`ui-b` 多 1 条 → 总数不变，仍绿；
- 文档多登记一个已不存在的探针 → 总数仍可能对上；
- `assertionsPerProbe` 只写不读，逐探针差异完全不可见。

修法：抽纯函数 `helpers/reconcile-assertions.mjs`，比较：

1. 文档探针集合 == 磁盘探针集合；
2. 每个探针的实测断言数 == 文档登记数；
3. 文档表不能为空；重复行也要失败；
4. 总数继续作为摘要输出，但不再单独决定通过。

失败信息给出每个差异（如 `ui-input 文档 71 / 实测 70`）。`PROBES_SUMMARY` 也带
`assertionMismatches`，方便 CI/脚本定位。

### 集成时抓到的真实问题

第一版把磁盘文件名 `ui-states.mjs` 直接与文档名 `ui-states` 比较 → 28 条全部被判成
「仅在文档中登记」。修正为对账时统一去掉 `.mjs` 后缀；磁盘文件名仍保留给日志与产物。

## 测试与 bite

新增 `web-probe-reconciliation.spec.ts`（3 例）：

- 逐探针一致才通过；**总数相同但两条互换必须失败**；
- 文档多登记 / 实测缺失都失败；
- 文档表为空直接失败（不静默跳过）。

**bite**：把 helper 的 `ok` 改回「只比总数」→ 互换用例 **1 failed**；复原绿。

## 验证

| 项                                                                                  | 结果                                 |
| ----------------------------------------------------------------------------------- | ------------------------------------ |
| 焦点 + 对账单测                                                                     | ✅ 12 passed                         |
| `web:probes`（3 jobs）                                                              | ✅ **28/28 · 1085 条断言逐探针一致** |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §67                           |

## 剩余（ADR-090 台账）

- **治理**：`package:patch` 自动 `git add/commit/tag`，且不重建。
