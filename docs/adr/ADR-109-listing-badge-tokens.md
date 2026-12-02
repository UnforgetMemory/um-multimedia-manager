# ADR-109: 列表页状态徽章并入状态几何/墨色令牌

- **日期**: 2026-12-02
- **状态**: Accepted（Bilibili/YouTube 列表徽章 11px/#fff → `--umm-status-badge-font-size` / `--umm-ink-on-fill`；+2 单测）
- **前置**: ADR-033/037（iOS 语义层）、ADR-040（视频叠加层状态令牌）、ADR-090（统一风格遗留项）
- **范围**: `apps/extension/src/entrypoints/content/ui/{bilibili,youtube}-listing.ts`、
  `apps/extension/tests/unit/listing-badge-tokens.spec.ts`

## 问题

Bilibili/YouTube 首页列表的状态徽章是 legacy light-DOM 注入，样式写死在 TS 模板里：

```css
font-size: 11px !important;
color: #fff !important;
```

而详情浮层已统一走 `STATUS_GEOMETRY`：

- `--umm-status-badge-font-size: 11px`（由 `status-geometry.ts` 注入）
- `--umm-ink-on-fill`（白墨，双主题同值）

同一个「已看/未看」语义在两处使用不同来源；调整状态几何或墨色时列表徽章不会跟随。

## 修法

两个列表徽章只改来源，不改视觉值：

```css
font-size: var(--umm-status-badge-font-size, 11px) !important;
color: var(--umm-ink-on-fill, #ffffff) !important;
```

`border-radius: 6px`、`padding: 2px 8px`、`line-height: 1.5` 保留——列表徽章是贴在第三方
卡片上的紧凑 pill，不复用推荐位 22–30px 方块徽章的 `badgeRadius`。

## 守卫（+2）

`listing-badge-tokens.spec.ts`：

1. 两个文件都必须含字号/墨色令牌，且不得再出现 `font-size: 11px !important` 或
   `color: #fff !important`；
2. `status-geometry.ts` 必须继续提供 `badgeFontSize` 与 `--umm-status-badge-font-size`
   （防变量名漂移）。

**bite**：把 Bilibili 字号改回 `11px !important` → **1 failed**；复原 **2 passed**。
相关列表布局/YouTube 测试共 **21 passed**。

## 验证

| 项                                                                                  | 结果         |
| ----------------------------------------------------------------------------------- | ------------ |
| `listing-badge-tokens.spec`                                                         | ✅ 2 passed  |
| 列表布局 + YouTube 相关                                                             | ✅ 21 passed |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §80   |

## 边界

- `color` fallback 写 `#ffffff` 而不是 `#fff`，与令牌层文档一致；
- 这是 CSS 值来源调整，视觉值不变（11px / 白墨）。
