# ADR-103: legacy CSS 注释出包（content.js −3.7 KiB）+ 表格骨架行高随角色刻度

- **日期**: 2026-12-02
- **状态**: Accepted（legacy CSS 注释剥离；UiTable 骨架高度改为 caption 角色派生；全量 Web e2e 唯一失败修复）
- **前置**: ADR-084（体积棘轮）、ADR-095（角色行高）、ADR-099（Sehuatang CSS 注释出包）
- **范围**: `entrypoints/content/styles/{global,component-styles}.ts`、`libraries/styles/toast-css.ts`、
  `entrypoints/content/utils/toast.ts`、`entrypoints/content/ui/{bilibili,youtube}-listing.ts`、
  `scripts/check-bundle-budget.mjs`、`packages/web-ui/src/table/Table.vue`、
  `apps/web/tests/e2e/web-ui-contracts.spec.ts`

## A. legacy content CSS 注释出包（安全压缩）

沿 ADR-099 的同款检查：JS 模板字符串里的 CSS 注释会原样进入 bundle。扫描 content 注入层
与共享样式，共发现 **3.9 KiB** 模板内注释（toast 1.9 / global 1.3 / 其它 0.7）。

处理：只剥模板字符串内部的 CSS 注释，章节说明保留 TS 注释/文件头。

| 指标         | 改前      | 改后                  |
| ------------ | --------- | --------------------- |
| `content.js` | 218.7 KiB | **215.0 KiB（−3.7）** |
| 8 入口合计   | 1393 KiB  | **1382 KiB**          |
| content 基线 | 219 KiB   | **216 KiB**           |

**bite**：塞回 2 KiB CSS 注释 → 216.9 KiB → `bundle:check` **1 failed**；复原绿。

## B. 全量 Web e2e 抓到骨架行高 1px 偏差

轮 53 后首次全量 Web e2e：**160 passed / 1 failed**。唯一失败：

```
真实数据行高度与骨架行一致
Expected: 37
Received: 38
```

根因：ADR-095 移除 `UiBadge` 的固定 `leading-tight` 后，caption 角色行高（1.4）生效，
记录表真实行从 37px 变为 38px；UiTable 骨架仍用固定 `h-5`（20px 内容）→ 37px。
这是有意的排版修正，但骨架没有跟着变，产生 1px CLS。

### 修法：骨架高度从角色刻度派生

```vue
class="block h-[calc(1.4*var(--ui-font-size-caption)+6px)] ..."
```

公式 = caption 行高（1.4 × 字号）+ badge 的上下 border/padding（6px）；随 1920/2560/3200
密度档一起缩放，不再写死 20px。e2e 期望更新为 38px（生产骨架已匹配真实行，不是放宽阈值）。

**bite**：骨架退回 `h-5` → `web-ui-contracts` **1 failed**；复原 **4 passed**。

## 验证

| 项                                                                             | 结果                                   |
| ------------------------------------------------------------------------------ | -------------------------------------- |
| 全量 Web e2e（修复前）                                                         | 160 passed / 1 failed（骨架 37 vs 38） |
| `web-ui-contracts.spec`（修复后）                                              | ✅ **4 passed**                        |
| `web:probes` / `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §74                             |

## 结论

本轮既压缩了 legacy 注入层，又用全量 Web e2e 捕获并修复了 ADR-095 的几何余波。
修复只改骨架高度与测试基线；其余 160 条全量结果仍有效。
