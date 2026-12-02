# ADR-108: 架构守卫复用注释感知导入解析

- **日期**: 2026-12-02
- **状态**: Accepted（共享 `strip-comments.cjs`；arch 与 orphan 同一口径；+3 单测）
- **前置**: ADR-106（orphan 注释感知）、ADR-090（审查指出 arch 同类风险）
- **范围**: `apps/extension/scripts/lib/strip-comments.cjs`、
  `apps/extension/scripts/check-architecture.cjs`、`apps/extension/scripts/check-orphan-tests.cjs`、
  `apps/extension/tests/unit/strip-comments.spec.ts`

## 问题

orphan 守卫已改为注释感知，但 `check-architecture.cjs` 的 `extractImports()` 仍在原始源码上
跑正则。注释里的 `@/` / `@umm/*` 引用会生成假的依赖边：

- 误报：注释掉的历史引用可能让架构守卫报出并不存在的越层；
- 规则漂移：两个守卫对同一个文件给出不同依赖图。

## 修法

1. 抽出 `scripts/lib/strip-comments.cjs`（状态机：normal/single/double/template，
   识别 `//` 与 `/* */`，保留字符串/模板内容，注释替换为空白）；
2. `check-orphan-tests.cjs` 删除本地副本，改为 require 共享模块（行为不变，self-test 10/10）；
3. `check-architecture.cjs` 的 `extractImports()` 先 `stripComments(code)` 再匹配。

## 验证

- 新增 `strip-comments.spec.ts` 3 例：注释移除/字符串保留、转义引号、注释替换不粘连 token；
- **bite**：在 `packages/web-ui/src/index.ts` 加一行注释
  `// import { forbidden } from '@/libraries/config';`
  - 有剥离：`arch:check` **PASS**；
  - 临时去掉 `stripComments`：`arch:check` **FAILED**，
    `D2. web-ui 包引用 src 别名：index.ts → @/libraries/config`；
  - 恢复后 PASS，并移除测试注释。

## 回归

| 项                                                                                  | 结果        |
| ----------------------------------------------------------------------------------- | ----------- |
| `strip-comments.spec`                                                               | ✅ 3 passed |
| `orphan:check --self-test`                                                          | ✅ 10/10    |
| `arch:check` / `orphan:check`                                                       | ✅ PASS     |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §79  |

## 边界

- 仍是字符串级解析，不是 TS AST；模板插值等复杂形态保持既有保守策略；
- 共享模块位于 `scripts/lib/`，不进入 src 模块图，不影响 orphan scope；
