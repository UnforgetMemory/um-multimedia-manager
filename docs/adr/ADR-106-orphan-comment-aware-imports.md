# ADR-106: orphan 导入图忽略注释，避免假覆盖

- **日期**: 2026-12-02
- **状态**: Accepted（新增字符串安全的 comment stripper；orphan self-test 8 → 10）
- **前置**: ADR-090（审查指出 orphan comment parsing fail-open）
- **范围**: `apps/extension/scripts/check-orphan-tests.cjs`

## 问题

`extractImports()` 直接在原始源码上跑 import/require 正则。注释里的 import 也会被当作真实依赖：

```ts
// import './commented-line';
/* import './commented-block'; require('./commented-require'); */
import { real } from './real';
```

旧行为返回 4 个 specifier，被注释的模块会被错误标记为「有测试覆盖」——orphan 守卫可被
注释假绿。与此同时，简单用 `//.*` 剥注释又会误伤字符串里的 `https://...//...`。

## 修法

新增依赖免费的 `stripComments(code)` 状态机：

- normal / single / double / template 四种内容状态；
- 识别 `//` 与 `/* */`，但字符串/模板内不剥；
- 处理转义字符；
- 注释替换为等长空白/换行，避免 token 粘连。

`extractImports()` 与 `isPureReexportBarrel()` 共用该函数，口径一致。

## 自证（+2）

1. 注释里的 import/require 不计入覆盖，只剩真实 `./real`；
2. 字符串 `https://example.com/a//b` 中的 `//` 不吃掉后面的真实 import。

orphan self-test：**8 → 10 seeds**。

**bite**：临时让 `extractImports` 跳过 `stripComments` → **1 seed broken**，
返回 `["./commented-line","./commented-block","./real","./commented-require"]`；
恢复后 **10/10**。

## 回归

| 项                                                                                  | 结果                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------- |
| `orphan:check --self-test`                                                          | ✅ 10/10                              |
| `orphan:check`                                                                      | ✅ PASS（335 covered / 34 baselined） |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §77                            |

## 边界

- 仍是字符串级解析，不替代 TypeScript AST；但注释/字符串这一最常见的假覆盖已堵；
- 动态拼接 import、模板字符串 `${}` 等仍按既有保守策略处理；
