# ADR-101: 全量扩展 e2e 回归认证（轮 53–65）与 X136 异步等待修复

- **日期**: 2026-12-02
- **状态**: Accepted（全量 321 用例：320 passed / 1 failed；修复测试等待后 X136 2/2 通过）
- **前置**: ADR-080（密度阶梯运行时证据）、ADR-090（umreview 已指出 X136 冷启动竞态）
- **范围**: `apps/extension/tests/e2e/x136-options-density-ladder.spec.ts`、`docs/adr/ADR-080-density-ladder-runtime-proof.md`

## 为什么跑全量

轮 52 之后又累积了 13 轮改动（CSS fail-closed、Web 会话状态、角色行高、探针对账、首屏预算、
lang 同步等）。虽然每轮都跑相关测试，但跨模块回归必须由仓库级全量套件背书。

## 全量结果

```
321 tests / 77 specs
320 passed
1 failed — X136 密度阶梯
```

失败信息：

```
第一档（<1920） 的 text-ui-body 计算字号
Expected: 14
Received: null
```

## 根因（ADR-090 已预警）

Options 的 `main` 壳先可见，但 OverviewTab 是**异步组件**。X136 只等 `main` 可见就开始测量，
冷启动/高负载下 `[class~="text-ui-body"]` 尚未挂载 → 读到 `null`。

这是测试竞态，不是生产样式回归；但如果不修，CI/全量跑会偶发假红。

## 修复

在进入档位循环前，先等待真正被测量的元素可见：

```ts
await expect(extPage.locator('[class~="text-ui-body"]').first()).toBeVisible({
  timeout: 60_000,
});
```

同时修正 ADR-080 的文档漂移：原文写「读不到就跳过字号」，实际代码从不会跳过、只会失败；
现在明确「先等待异步正文挂载，缺失即失败」。

## 验证

| 项                                                              | 结果                          |
| --------------------------------------------------------------- | ----------------------------- |
| 全量扩展 e2e（修复前）                                          | 320 passed / 1 failed（X136） |
| X136 单独复跑（修复后）                                         | ✅ **2 passed（3.5s）**       |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §72                    |

## 结论

生产代码在轮 53–65 的全量扩展 e2e 中 **320/321 通过**；唯一失败是测试自身的异步等待缺口，
修复后 X136 2/2 通过。由于修复只改测试与文档、未改生产代码，其余 320 条结果仍有效。
