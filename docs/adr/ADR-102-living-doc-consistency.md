# ADR-102: 活文档防漂移——DESIGN_GUIDE / web-ui README 回到当前事实

- **日期**: 2026-12-02
- **状态**: Accepted（修正 8 类退役文案；新增 3 例文档一致性守卫；单测 3761 → 3764）
- **前置**: ADR-018（令牌分层）、ADR-035（移除 umm 前缀）、ADR-086/092（CSS 资产化）、ADR-095（角色行高）
- **范围**: `docs/DESIGN_GUIDE.md`、`packages/web-ui/README.md`、
  `apps/extension/tests/unit/design-guide-consistency.spec.ts`

## 问题

ADR-090 审查记录 DESIGN_GUIDE 已过时，且 `doc:check` 只验证「路径存在」，不验证
「路径就是当前事实」。本轮逐项复核并修正：

| 退役文案                                            | 当前事实                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `wish=amber`                                        | **violet**（ADR-036 P2 起）                                                             |
| 内置 84 组 / 80 对对比度断言                        | 数量会随 ADR 增长，文档改为「以 ds:check 输出为准」，不再写脆弱的固定数                 |
| `css-map 'static-tokens'`                           | `CSS_CHUNK_NAMES` + `PAGE_CSS_PRESETS`                                                  |
| `@/content/douban/styles/*.css?raw`                 | 构建前同步到 `apps/extension/icons/douban-css/`，运行时 `composeStylesForPageLazy` 拉取 |
| `[Section 2.5](#25-hardcoded-color-tokens-layer-3)` | 锚点已失效 → 指向 Token Naming Convention                                               |
| `--usl-ink-on-fill`                                 | `--umm-ink-on-fill`（legacy light-DOM 与 toast 共用）                                   |
| Toast 旧 indigo/半透明渐变                          | ADR-037 iOS 反馈色实底档（success/error/info/loading 四组）                             |
| 要求 `umm:` 前缀 / `cva` 全局覆盖                   | `umm:` 已随 ADR-035 移除；复用 `@umm/web-ui` `Ui*` 原语                                 |
| 重复的 `shared/ui` 旧目录树                         | 当前 monorepo：`apps/extension/src` + `packages/web-ui/src` + `apps/web/src`            |

`packages/web-ui/README.md` 同时消除排版章节的重复禁令，并补上
「角色类上不再叠加固定 `leading-*`」（ADR-095）。

## 新增守卫（+3）

`design-guide-consistency.spec.ts`：

1. 退役路径、色值事实、旧组件规则不得回流；
2. 当前 CSS 资产管线与语义令牌必须存在；
3. 目录树不得重复，README 不得把原语例外写成全局许可。

**bite**：把 `wish=violet` 改回 `wish=amber` → **2 failed**；复原 **3 passed**。

## 验证

| 项                                                                                  | 结果                                         |
| ----------------------------------------------------------------------------------- | -------------------------------------------- |
| `design-guide-consistency.spec`                                                     | ✅ 3 passed                                  |
| `doc:check`                                                                         | ✅ 通过（87 处活文档指针；退役路径不再登记） |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §73                                   |

## 边界

- 本轮只改文档与测试，未改生产代码；
- DESIGN_GUIDE 仍保留明确标注的「历史快照」章节（用于解释约束来源），守卫只禁止把退役事实
  重新写进当前规范；
- 后续再遇到文档漂移，优先扩展本 guard 的 `retired` 清单，而不是只改文字。
