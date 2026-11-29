# ADR-040: 视频浮层（Bilibili/YouTube）与列表徽章并入 iOS 设计语言

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「并入 iOS/web-ui 设计语言」；承接 ADR-037 后的最后一块 pre-iOS 皮肤面）
- **前置**: ADR-033（iOS 语言）、ADR-036（wish 紫）、ADR-037（legacy 注入层 iOS）；只读审计 §1.6（2026-11-25）
- **范围**: `apps/extension/src/entrypoints/content/ui/`（`video-overlay-pure` / `video-overlay-styles` / `video-overlay-modal` / `video-overlay-recommendations`）、`bilibili-listing` / `youtube-listing` 的徽章 CSS；**不改**站点主题字典（宿主仿色策略）与播放器/记录逻辑

## 背景（实测）

1. 视频浮层的状态色板 `STATUS_COLORS = ['#4d5870','#b45309','#047857','#2563eb']` 仍是 pre-iOS 调色板：wish=amber（ADR-036 已把全仓 wish 统一为紫）、done=green-700、doing=blue-600，且被 **4 个模块 + 两个站点列表徽章**共享（单点改即全站统一）。
2. 深色宿主卡（bilibili `#2a2a3e`、youtube `#212121`）上的徽章文字直接用 fill 档：紫/绿/蓝在深卡上只有 **2.4–3.5:1**（不达 AA）；浅色卡（`#fff`）上同一组值却需要深档——单色不可能同时满足两种宿主。
3. 几何/排版越档：FAB 圆角 14、badge 圆角 9、状态/操作按钮圆角 8、badge 字号 10px、过渡 `0.25s/0.2s/0.15s`（iOS 刻度外）。

## 决策

### D1 状态色板 = iOS 状态族（fill 档，白墨）

| 状态 | 旧 | 新 | 白字对比 |
| --- | --- | --- | --- |
| 0 未看（未标记） | slate `#4d5870` | `#69696e`（`--ui-st-none` 中性档；此语义不是「不想看」红） | 5.46 |
| 1 想看 | amber `#b45309` | `#8944ab`（ADR-036 wish 紫 = `--ui-st-wish`） | 6.04 |
| 2 已看 | green-700 `#047857` | `#1b7a3d`（`--ui-st-done`） | 5.39 |
| 3 在看 | blue-600 `#2563eb` | `#0066cc`（`--ui-brand-solid` 实底） | 5.57 |

### D2 深色宿主卡徽章文字使用 iOS dark 文字档

新增 `STATUS_TEXT_COLORS_DARK = ['#98989d','#bf8be0','#4cd07d','#64b5ff']`（web-ui dark status text 同源）。
`sBadge(...)` 与 `sStatusBtn(..., isDark)` 在深色宿主卡上用它作**文字/描边**（active 仍是 fill 实底白墨），
实测在 bilibili `#2a2a3e` / youtube `#212121` 上 **4.88–7.09**，全部 AA；浅色卡继续用 fill 档（5.39–6.04）。

### D3 几何/排版/动效进 iOS 刻度

| 项 | 旧 | 新 |
| --- | --- | --- |
| FAB 圆角 | 14 | **12**（浮层档） |
| badge 圆角 / 字号 | 9 / 10px | **8**（微件档）/ **11px**（caption） |
| 状态/取消/保存按钮圆角 | 8 | **10**（控件档） |
| 推荐卡徽章字号 | 10px | **11px**，行高 1.6→1.4 |
| FAB 过渡 | `0.25s/0.2s` | **240/180ms + iOS standard 曲线** |
| 状态按钮过渡 | `0.15s` | **120ms**（状态色） |
| 列表徽章字体 | 硬编码 Microsoft YaHei / Roboto | **`inherit`**（L3 注入纪律：不把宿主字体写死） |

### D4 刻意保留（宿主仿色策略）

`ThemeVars`（card/overlay/bbg/mutedFg/ratingBtn 等）继续按站点取色（bilibili 深紫卡、youtube `#212121`）——
视频浮层贴在宿主播放器/推荐卡上，仿宿主 chrome 是设计意图（与 ADR-037 的 L3 值统一不冲突：那是**语义色**，
这里只是容器表面）。`STATUS_LABELS`/显示顺序/记录逻辑零改动。

### D5 守卫（bite 双证）

- `ds:check` 新增 **video overlay iOS 状态色板守卫**：`STATUS_COLORS` 必须等于 iOS fill 四档、旧
  `#4d5870/#b45309/#047857/#2563eb` 回退即红、`STATUS_TEXT_COLORS_DARK` 四档必须成对存在。
- 新增 `tests/unit/video-overlay-ios.spec.ts`（7 例）：色板钉值、白墨 AA、深/浅宿主卡文字 AA、
  `sBadge` 按主题选档、`sStatusBtn` active/inactive、FAB/按钮几何与动效刻度。
- bite 实证：`STATUS_COLORS` 改回旧调色板 → `ds:check` 2 红 + spec 3 红；还原后分别全绿。

## 验证

| 项 | 结果 |
| --- | --- |
| `npm run ds:check` | ✅ 80 对对比度 + 新增 video overlay iOS 状态色板守卫全绿 |
| 定向单测（新 spec + video-overlay + bilibili/youtube listing + x26c2 入口） | ✅ **63 passed** |
| 扩展 e2e（imdb×4 含 ADR-037 computed-style 探针、bilibili 千卡 chunked） | ✅ **5 passed（12.4s）** |
| 全量 `test:unit` | ✅ **3646 passed / 0 failed** |
| `npm run type-check`（6 workspace）/ 13 项静态门禁 / `npm run build` | ✅ 全绿 / ALL PASS / exit 0（bilibili.js 49.46 kB、youtube 54.51 kB，预算内） |
| bite 双证 | ✅ 见 D5（ds:check 2 红 + spec 3 红 → 还原全绿） |

## 风险与剩余

1. 视频浮层视觉变化：FAB/badge/按钮圆角与状态色（amber wish→紫）可感知，但方向与全仓 iOS 语言一致。
2. 站点主题字典仍是宿主仿色（刻意）；若后续要统一为 iOS Grouped，需单独裁决（会与宿主页面观感冲突）。
3. 列表徽章字体改 `inherit` 后跟随宿主字体——这正是 L3 注入纪律；若宿主字体异常则由宿主负责。
