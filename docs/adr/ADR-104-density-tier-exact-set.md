# ADR-104: 密度档守卫改为精确集合校验（缺档/多档/重复档都变红）

- **日期**: 2026-12-02
- **状态**: Accepted（`ds:check` 强制 `1920/2560/3200` 三档；+3 自证；36 → 39 cases）
- **前置**: ADR-046（密度档角色完备性）、ADR-090（审查指出 density guard fail-open）
- **范围**: `apps/extension/scripts/check-design-tokens.cjs`

## 问题

原 `checkDensityTiers()` 只检查「找到的每一档是否抄齐角色」。如果整档被删除：

- 1920 档消失；
- 2560/3200 档仍有全部角色；

守卫仍然通过。也就是说「档位集合」本身没有契约，只有「已存在档位的角色完整性」有契约。

## 修法

新增唯一事实源：

```js
const DENSITY_TIER_WIDTHS = [1920, 2560, 3200];
```

`checkDensityTiers(themeCss, expectedWidths = DENSITY_TIER_WIDTHS)` 在角色检查之外比较：

- **缺失档**：expected 有、actual 无；
- **额外档**：actual 有、expected 无（必须显式修订 ADR/守卫，不能悄悄加档）；
- **重复档**：同一 min-width 出现多次。

纯函数保留 `expectedWidths` 参数，供单测构造最小样本；生产调用使用默认三档。

## 自证（+3）

| 用例                           | 期望                                  |
| ------------------------------ | ------------------------------------- |
| 样本只有 1920 档，默认期望三档 | `missing density tier(s) 2560,3200px` |
| 样本只有 1920 档，额外 3840 档 | `unexpected density tier(s) 3840px`   |
| 两个 1920 档                   | `duplicate density tier(s) 1920px`    |

原「角色齐全通过 / 漏角色变红 / 完全无档变红」三例保留；自证总数 **36 → 39**。

**bite**：从 `theme.css` 删除 1920 档 → `ds:check FAILED (1)`，错误明确为
`missing density tier(s) 1920px (expected 1920/2560/3200)`；复原绿。

## 验证

| 项                                                                                  | 结果        |
| ----------------------------------------------------------------------------------- | ----------- |
| `ds:check --self-test`                                                              | ✅ 39 cases |
| `ds:check`                                                                          | ✅ 通过     |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §75  |

## 边界

- 额外档必须显式修改 `DENSITY_TIER_WIDTHS` 并补 ADR，这是有意的摩擦；
- overlay CSS 的 3840/5120 是另一套浮层几何档，不在 `theme.css` 的 SPA 密度契约内；
- 未改变任何角色值或视觉结果，只补上静态契约。
