# ADR-044: legacy 注入层暗面并入 iOS Grouped（色花堂以 compat 覆盖保留 ADR-036 观感）

- **日期**: 2026-11-25
- **状态**: Accepted（收口 ADR-037 D8 遗留的「暗色 Vibrancy 例外」；用户目标「并入 iOS/web-ui 设计语言」）
- **前置**: ADR-021（Vibrancy）、ADR-036（色花堂 P2 面板裁决锁定其暗面观感）、ADR-037（legacy 注入层并入 iOS，D8 把暗面延后）
- **范围**: `entrypoints/content/styles/tokens.ts`、`libraries/styles/tokens.static.css`、`scenario/sehuatang/styles.ts`、`scripts/check-design-tokens.cjs`、相关 spec 与 e2e 探针

## 背景

ADR-037 已把 legacy 注入层的**亮面与语义色**并入 iOS，但暗面仍停在 ADR-021 Vibrancy 调色板
（raised `#1f2531`、hover `#262d3b`、secondary `#a9b4c6`、muted `#8b98ad`），与已并入 iOS 的
doulist 模态 / toast / SPA / web 混用两套暗面（中性 vs 蓝灰）。当时的裁决是「共享 THEME_VARS 与
ADR-036 P2（色花堂面板裁决）绑在一起，改动会修订一份已 Accepted 的记录」。

本轮把这两件事拆开：**legacy 注入层**改 iOS 中性 Grouped 档；**色花堂浮层**在 `uslVarsForHost()`
的重宿主输出末尾追加一层 compat 覆盖，精确还原 ADR-036 P2 的四个暗面值（同选择器后出现 ⇒ 层叠胜出）。

## 决策

### D1 legacy 注入层暗面 = iOS Grouped（web-ui theme.css 同源）

| 令牌 | 旧值 | 新值 | 依据 |
| --- | --- | --- | --- |
| `COLOR_OVERLAY_SURFACE_RAISED_DARK` | `#1f2531`（neutral-850） | `#28282b`（新增 static `ios-surface-2-dark` = web-ui `--ui-surface-2` dark） | page→raised 1.16，落在 1.12–1.16 表面契约 |
| `COLOR_OVERLAY_SURFACE_HOVER_DARK` | `#262d3b`（neutral-800） | `#3a3a3c`（static `vibrancy-2`，iOS systemGray4 dark） | 与 raised 拉开可见 hover |
| `COLOR_OVERLAY_TEXT_SECONDARY_DARK` | `#a9b4c6` | `#c7c7cc`（新增 static `ios-ink-soft-dark` = `--ui-ink-soft` dark） | raised 8.73 / surface 10.10 / hover 6.74 |
| `COLOR_OVERLAY_TEXT_MUTED_DARK` | `#8b98ad` | `#8e8e93`（新增 static `ios-muted-dark` = `--ui-muted` dark） | raised 4.51 / surface 5.22 |

`COLOR_OVERLAY_SURFACE_DARK`（page 角色）保持 `#1c1c1e` 不动——它与色花堂 shell 背景/首帧涂色同源，
改它会把「整页底」而不是「面板层级」换掉。三个新增静态令牌均被 `tokens.ts` 映射消费（非死令牌）。

### D2 色花堂 compat 覆盖（不修订已 Accepted 的 ADR-036）

`scenario/sehuatang/styles.ts` 新增 `SEHUATANG_DARK_COMPAT`，追加在 `:host` 重宿主块之后：

```css
:host(.umm-theme--dark) {
  --umm-surface-raised: #1f2531;
  --umm-surface-hover: #262d3b;
  --umm-overlay-text-secondary: #a9b4c6;
  --umm-overlay-text-muted: #8b98ad;
}
```

- 观感与 ADR-036 P2 记录**逐值一致**（截图/像素级不回退）；
- 值与「必须晚于重宿主块」由 `sehuatang-styles.spec` 新断言钉死（漂移即红，改它必须同步 ADR-036）；
- 注释写明这是共享 THEME_VARS 的兼容层，不是「色花堂还在用旧设计语言」的许可。

### D3 刻意不做

- 不动亮面（ADR-037 已完成）；不动 doulist 模态 / video overlay / toast（各自主题，已并入 iOS）。
- 不为色花堂引入第二套变量源：compat 覆盖只还原 4 个值，其余继续共享 THEME_VARS。
- 不改 `--umm-surface` 暗色 page 档（见 D1）。

## 守卫与验证

- `ds:check`：`SPOT_CHECKS` 改映射（raised→`ios-surface-2-dark`、hover→`vibrancy-2`、secondary/muted→新增
  暗面静态档）；`DARK_OVERRIDES` 移除旧的 secondary/muted 钉值；**对比度 80→84 对**（新增 ink-soft 8.73/6.74、
  muted 4.51/5.22）。
- `global-styles-tokens.spec` 暗面 pin 同步；`sehuatang-styles.spec` 新增 compat 顺序+逐值断言；
  `imdb-detail-roundtrip` 的浏览器级探针改量新值（panel `rgb(40,40,43)`、secondary `#c7c7cc`）。
- bite 实证：①`COLOR_OVERLAY_TEXT_MUTED_DARK` 回退 `#8b98ad` → ds:check 1 红；②compat 值漂移 → sehuatang spec 红；
  均还原后全绿。

| 项 | 结果 |
| --- | --- |
| `npm run ds:check` | ✅ 84 对全绿 |
| 定向单测（tokens/sehuatang-styles/sehuatang-controls/doulist/x26g） | ✅ 64 passed |
| 扩展 e2e（imdb 4 含浏览器探针 + sehuatang list/index） | ✅ 6 passed（9.2s） |
| `test:unit` 全量 / 13 项静态门禁 / `build` | ✅ **3665 passed / 0 failed** / ALL PASS / exit 0 |

## 风险与剩余

1. legacy 面板暗面从蓝灰变中性（可感知但方向与全仓一致）；`#28282b` 对 `#1c1c1e` 的 1.16 层级差与 web-ui 契约一致。
2. 色花堂 compat 是**字面量复制**（4 个值）——由 spec 钉死 + 注释指向 ADR-036；若将来色花堂要并入 iOS 中性暗面，
   删除 compat 块并修订 ADR-036 即可（改动面：styles.ts + 一条 spec + 文档）。
3. 全量 `web:probes`/`web:e2e` 与本轮无关（web-ui 未改）；扩展 e2e 全量仍只在本地认证波跑。
