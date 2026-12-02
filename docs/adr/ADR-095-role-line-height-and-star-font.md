# ADR-095: 设计语言收口——角色行高与浮层星级字号不再旁路刻度

- **日期**: 2026-12-02
- **状态**: Accepted（移除 6 处固定 `leading-*`；星级字号归位 24/28/48；`ds:check` 新增两道守卫）
- **前置**: ADR-034（Douban 固定字号刻度）、ADR-046（web-ui 密度档角色排版）、ADR-090（umreview M6/M7）
- **范围**: `packages/web-ui/src/{checkbox,dialog,alert,badge}`、`apps/extension/src/scenario/douban/styles/interest.css`、
  `apps/extension/scripts/check-design-tokens.cjs`

## M6：角色行高被固定 `leading-*` 压住

`text-ui-*` 角色类已经随 1920/2560/3200 档位调整字号与行高，但下列组件又叠加固定行高：

| 文件                     | 固定值             | 4K 后果                 |
| ------------------------ | ------------------ | ----------------------- |
| `Checkbox.vue` label     | `leading-5` = 20px | body 20px → 行高比 1.00 |
| `Checkbox.vue` hint      | `leading-4` = 16px | small 16px → 1.00       |
| `Dialog.vue` title       | `leading-snug`     | 覆盖角色行高            |
| `Dialog.vue` description | `leading-5`        | 覆盖角色行高            |
| `Alert.vue`              | `leading-relaxed`  | 覆盖角色行高            |
| `Badge.vue`              | `leading-tight`    | 覆盖角色行高            |

修法：**删除这 6 处固定行高**，统一由角色类提供。图标字形仍可用 `leading-none`（Input 清除钮）。

守卫（`ds:check`）：凡 `class` 同时含 `text-ui-*` 与 `leading-*`（除 `leading-none`）即失败；
自证用例覆盖「允许角色类 / 允许图标 leading-none / 固定 leading 变红」。

**bite**：给 Checkbox 加回 `leading-5` → `ds:check FAILED (1)`，错误明确指向
`packages/web-ui/src/checkbox/Checkbox.vue`；复原绿。

## M7：`--umm-star-font` 绕过浮层字号刻度

`interest.css` 通过 `font-size: var(--umm-star-font)` 读取 22/24/28/30/34/38/42/46px；
旧守卫对 `var(` 直接放行，所以这些刻度外值全绿。

ADR-034 的合法刻度：**11/12/13/14/16/20/24/28/48**。归位策略：

| 档位        | 旧值        | 新值   |
| ----------- | ----------- | ------ |
| 320px       | 22          | **24** |
| 375–1536px  | 24          | 24     |
| 1536–3200px | 28/30/34/38 | **28** |
| ≥3840px     | 42/46       | **48** |

守卫：除检查 `font-size:` 声明外，也解析 overlay CSS 里的 `--umm-*font*: Npx`，
值不在刻度内即失败，堵住「自定义属性旁路」。

**bite**：把 `--umm-star-font` 改回 22px → `ds:check FAILED`，错误明确指向
`interest.css: --umm-star-font 22px is off the iOS font scale`；复原绿。

## 验证

| 项                                    | 结果                                          |
| ------------------------------------- | --------------------------------------------- |
| `ds:check`                            | ✅ 通过（新增角色行高守卫，35 → **36** 自证） |
| `type-check` / `test:unit` / 其余门禁 | 见审计 §66（本轮末复跑）                      |
| `web:probes` / 浮层 e2e               | 见审计 §66                                    |

## 剩余（ADR-090 台账）

- **M1** 焦点窗口 1600 vs 960ms；**M2** 探针对账只比总数；**治理**：`package:patch` 自动 commit/tag。
