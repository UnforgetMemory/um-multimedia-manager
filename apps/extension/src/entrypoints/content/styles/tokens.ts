/**
 * UMM Design Tokens — Content Script Colors (Layer 3)
 *
 * ADR-018: values are DERIVED from src/libraries/styles/tokens.static.css
 * (the single source of truth). This file exists because global-injected
 * styles are JS template strings in scopes where CSS variables don't exist.
 * scripts/check-design-tokens.cjs (npm run ds:check) verifies this file
 * stays aligned with the static palette — run it after any color change.
 *
 * Semantic map (unified across all layers):
 *   done/watch = green · wish = violet (ADR-036 P2) · doing/watched = blue · none = red
 *   primary = iOS systemBlue solid pair (ADR-037) · minus = amber · plus = green
 *   original = indigo (NeoDB 品牌例外) · open = violet
 *
 * ADR-037：本层（legacy light-DOM 注入）并入 ADR-033 iOS 语言——只改值不改名，
 * 文字档/实底档分离、暗色表面改 iOS 中性 Grouped 档；旧 indigo/navy 调色板移除。
 *
 * Usage: import and interpolate into style templates.
 */

// ==================== Primary — iOS systemBlue solid pair (ADR-037) ====================
// ADR-033 D1：文字/图标档与实底档分离。填充走 ios-brand-fill/strong（白字 5.57/6.73:1），
// 文字/焦点环由 --umm-accent 承担（#0062cc 对白 5.80:1）。旧 indigo 渐变 = pre-iOS 调色板。
// Primary is a surface-pair token; filled controls use the separate accessible fill tier.
export const COLOR_PRIMARY_START = '#0066cc'; // static ios-brand-fill (white 5.57:1)
export const COLOR_PRIMARY_END = '#0057ad'; // static ios-brand-strong (white 7.08:1)
export const COLOR_PRIMARY_SHADOW = 'rgba(0, 102, 204, 0.35)';
export const COLOR_PRIMARY_START_DARK = '#0a6fdb'; // static ios-brand-fill-dark (white 4.87:1)
export const COLOR_PRIMARY_SHADOW_DARK = 'rgba(10, 111, 219, 0.4)';

// ==================== Success Green (Done) ====================
export const COLOR_DONE_START = 'rgba(4, 120, 87, 0.97)'; // static green-700 (AA: pairs with near-white text)
export const COLOR_DONE_END = 'rgba(6, 95, 70, 0.98)'; // static green-800
export const COLOR_DONE_TEXT = '#ecfdf5'; // static green-50
export const COLOR_DONE_BORDER = 'rgba(167, 243, 208, 0.28)'; // green-200 alpha
export const COLOR_DONE_SHADOW = 'rgba(4, 120, 87, 0.3)';
export const COLOR_DONE_START_DARK = 'rgba(4, 120, 87, 0.96)'; // static green-700 (AA compliance)
export const COLOR_DONE_TEXT_DARK = '#ecfdf5';
export const COLOR_DONE_BORDER_DARK = 'rgba(110, 231, 183, 0.24)';
export const COLOR_DONE_SHADOW_DARK = 'rgba(5, 150, 105, 0.35)';

// ==================== Wish Violet (ADR-036 P2: wish semantic = purple family) ====================
// 与豆瓣徽章 violet 决策（ds:check round-4 C1）与 web-ui --ui-st-wish 同族。
// 实底（徽章/chip/磁力钮）走 violet 渐变（600→700）× **白墨**：白字 4.53（top）/6.04（end）。
// 浅色面上的 wish **文字档**（#8944ab，soft 底 5.12）是另一套语义，见
// --umm-color-status-wish / web-ui --ui-st-wish；不可拿来做实底上的墨。
export const COLOR_WISH_START = '#9a5bc0'; // violet-600 gradient top (white ink 4.53:1)
export const COLOR_WISH_END = '#8944ab'; // violet-700 (white ink 6.04:1)
export const COLOR_WISH_TEXT = '#ffffff'; // WHITE ink on the violet fill (P2 补正；墨=填充 1.0:1 曾不可读)
export const COLOR_WISH_BORDER = 'rgba(148, 96, 196, 0.3)'; // violet-300 alpha
export const COLOR_WISH_SHADOW = 'rgba(124, 58, 183, 0.3)';
export const COLOR_WISH_FILL_DARK = '#6b3d99'; // violet-700 flat x WHITE ink (7.63:1; dark family flat-solid convention)
export const COLOR_WISH_INK_DARK = '#ffffff'; // white ink on violet fill (douban badge C1 parity)
export const COLOR_WISH_BORDER_DARK = 'rgba(191, 139, 224, 0.45)'; // violet-300 alpha
export const COLOR_WISH_SHADOW_DARK = 'rgba(0, 0, 0, 0.35)';

// ==================== Doing Blue ====================
export const COLOR_DOING_START = '#2563eb'; // static blue-600 (AA with white)
export const COLOR_DOING_END = '#1d4ed8'; // static blue-700
export const COLOR_DOING_TEXT = '#eff6ff'; // static blue-50
export const COLOR_DOING_BORDER = 'rgba(191, 219, 254, 0.26)'; // blue-200 alpha
export const COLOR_DOING_SHADOW = 'rgba(37, 99, 235, 0.3)';
export const COLOR_DOING_START_DARK = '#2563eb'; // static blue-600 (AA)
export const COLOR_DOING_TEXT_DARK = '#eff6ff';
export const COLOR_DOING_BORDER_DARK = 'rgba(147, 197, 253, 0.24)';
export const COLOR_DOING_SHADOW_DARK = 'rgba(59, 130, 246, 0.35)';

// ==================== Danger Red (None) ====================
export const COLOR_NONE_START = 'rgba(185, 28, 28, 0.96)'; // static red-700 (AA)
export const COLOR_NONE_END = 'rgba(153, 27, 27, 0.98)'; // static red-800
export const COLOR_NONE_TEXT = '#fef2f2'; // static red-50
export const COLOR_NONE_BORDER = 'rgba(254, 202, 202, 0.26)'; // red-200 alpha
export const COLOR_NONE_SHADOW = 'rgba(185, 28, 28, 0.3)';
export const COLOR_NONE_START_DARK = 'rgba(185, 28, 28, 0.96)'; // static red-700
export const COLOR_NONE_TEXT_DARK = '#fef2f2';
export const COLOR_NONE_BORDER_DARK = 'rgba(252, 165, 165, 0.24)';
export const COLOR_NONE_SHADOW_DARK = 'rgba(220, 38, 38, 0.35)';

// ==================== Warning Amber (Minus) — aligned with design-tokens.css ====================
export const COLOR_MINUS_START = '#d97706'; // static amber-600
export const COLOR_MINUS_END = '#b45309'; // static amber-700
export const COLOR_MINUS_SHADOW = 'rgba(180, 83, 9, 0.3)';
export const COLOR_MINUS_SHADOW_DARK = 'rgba(146, 64, 14, 0.4)';

// ==================== Success Button (Plus) — aligned with design-tokens.css ====================
export const COLOR_PLUS_START = '#059669'; // static green-600
export const COLOR_PLUS_END = '#047857'; // static green-700
export const COLOR_PLUS_SHADOW = 'rgba(4, 120, 87, 0.3)';
export const COLOR_PLUS_SHADOW_DARK = 'rgba(6, 95, 70, 0.4)';

// ==================== Info Button (Original) — aligned with design-tokens.css ====================
export const COLOR_ORIGINAL_START = '#4f46e5'; // static indigo-600 (AA with white)
export const COLOR_ORIGINAL_END = '#4338ca'; // static indigo-700
export const COLOR_ORIGINAL_SHADOW = 'rgba(79, 70, 229, 0.3)';
export const COLOR_ORIGINAL_SHADOW_DARK = 'rgba(79, 70, 229, 0.4)';

// ==================== NeoDB Glow (emerald) ====================
export const COLOR_NEOGLOW_BASE = 'rgba(16, 185, 129, 0.35)'; // static green-500
export const COLOR_NEOGLOW_BRIGHT = 'rgba(52, 211, 153, 0.45)'; // static green-400
export const COLOR_NEOGLOW_SHADOW_1 = 'rgba(16, 185, 129, 0.4)';
export const COLOR_NEOGLOW_SHADOW_2 = 'rgba(16, 185, 129, 0.25)';
export const COLOR_NEOGLOW_SHADOW_3 = 'rgba(16, 185, 129, 0.15)';
export const COLOR_NEOGLOW_BASE_DARK = 'rgba(16, 185, 129, 0.25)';
export const COLOR_NEOGLOW_SHADOW_1_DARK = 'rgba(16, 185, 129, 0.3)';
export const COLOR_NEOGLOW_SHADOW_2_DARK = 'rgba(16, 185, 129, 0.2)';
export const COLOR_NEOGLOW_SHADOW_3_DARK = 'rgba(16, 185, 129, 0.1)';

// ==================== Neutral ====================
export const COLOR_CHIP_SHADOW = 'rgba(15, 23, 42, 0.16)';
export const COLOR_CHIP_SHADOW_HOVER = 'rgba(15, 23, 42, 0.28)';
export const COLOR_CHIP_BORDER = 'rgba(33, 38, 45, 0.18)';
export const COLOR_RATING_BG = 'rgba(255, 255, 255, 0.96)';
export const COLOR_RATING_TEXT = '#10141b'; // static neutral-950
export const COLOR_SURFACE_DARK = '#1c1c1e'; // vibrancy-0 (options/popup page + overlay shell)
export const COLOR_SURFACE_LIGHT = '#f2f2f7'; // --ui-page light（html 背景镜像；旧 #f7f9fc 是 pre-iOS 冷灰）
export const COLOR_ACCENT_APPLE = '#0a84ff'; // Radix/Apple interactive highlight
// ADR-034 P2：Douban 浮层早期外壳（首帧预涂）对齐 iOS Grouped 表面与文字档。
// 早期外壳在 ?raw 令牌组合之前就要出图，只能持字面量；值与 web-ui theme.css 一致。
export const COLOR_SHELL_PAGE_LIGHT = '#f2f2f7'; // --ui-page
export const COLOR_SHELL_INK_LIGHT = '#1c1c1e'; // --ui-ink
export const COLOR_SHELL_MUTED_LIGHT = '#636366'; // --ui-muted
export const COLOR_SHELL_ACCENT_LIGHT = '#0062cc'; // --ui-brand（对白 5.80:1）
export const COLOR_SHELL_INK_DARK = '#ffffff'; // --ui-ink（dark）
export const COLOR_SHELL_MUTED_DARK = '#8e8e93'; // --ui-muted（dark，对 #1c1c1e 5.22:1）
export const COLOR_RATING_BG_DARK = 'rgba(38, 45, 59, 0.96)'; // static neutral-800
export const COLOR_RATING_TEXT_DARK = '#fbfcfe'; // static neutral-25

// ==================== Overlay Surfaces (ADR-036 P2: iOS Grouped 表面阶梯) ====================
// light = iOS systemGroupedBackground（page #f2f2f7 / surface #fff / surface-2 #f0f0f5）；
// 暗色保留 ADR-021 Vibrancy 三层（iOS Vibrancy 同源，D1 保留项）。
export const COLOR_OVERLAY_SURFACE = '#f2f2f7'; // --ui-page (systemGroupedBackground)
export const COLOR_OVERLAY_SURFACE_RAISED = '#ffffff'; // --ui-surface (secondarySystemGroupedBackground)
export const COLOR_OVERLAY_SURFACE_HOVER = '#f0f0f5'; // --ui-surface-2 (对卡 1.136)
export const COLOR_OVERLAY_SURFACE_DARK = '#1c1c1e'; // vibrancy-0
// ADR-044：暗面并入 iOS Grouped（与 web-ui theme.css 同源档）——legacy 注入层用中性
// page/surface-2/文字三档；色花堂浮层经 sehuatang/styles.ts 的 compat 覆盖保持 ADR-036 P2
// 的 Vibrancy 观感（已 Accepted 的记录不因共享 THEME_VARS 被动改写）。
export const COLOR_OVERLAY_SURFACE_RAISED_DARK = '#28282b'; // static ios-surface-2-dark
export const COLOR_OVERLAY_SURFACE_HOVER_DARK = '#3a3a3c'; // static vibrancy-2 (systemGray4 dark)
export const COLOR_OVERLAY_BORDER = '#d1d1d6'; // --ui-line (iOS Separator)
export const COLOR_OVERLAY_BORDER_STRONG = '#87878c'; // --ui-line-strong (对白 3.57 / 对页 3.20)
export const COLOR_OVERLAY_BORDER_DARK = 'rgba(255, 255, 255, 0.1)'; // static white-a10
export const COLOR_OVERLAY_BORDER_STRONG_DARK = 'rgba(255, 255, 255, 0.12)'; // static white-a12 (DESIGN_GUIDE outline, dark)
export const COLOR_OVERLAY_TEXT_PRIMARY = '#1c1c1e'; // --ui-ink (label，对页 15.25 / 对卡 17.01)
export const COLOR_OVERLAY_TEXT_SECONDARY = '#48484a'; // --ui-ink-soft (secondaryLabel 可访问档)
export const COLOR_OVERLAY_TEXT_MUTED = '#636366'; // --ui-muted (tertiaryLabel 可访问档，对页 5.37)
export const COLOR_OVERLAY_TEXT_PRIMARY_DARK = '#eaeef5'; // static neutral-100
// ADR-044：暗面文字改 iOS 中性档（web-ui dark ink-soft/muted 同值）。
export const COLOR_OVERLAY_TEXT_SECONDARY_DARK = '#c7c7cc'; // static ios-ink-soft-dark（raised 8.73 / surface 10.10）
export const COLOR_OVERLAY_TEXT_MUTED_DARK = '#8e8e93'; // static ios-muted-dark（raised 4.51 / surface 5.22）
export const COLOR_OVERLAY_ACCENT = '#0062cc'; // --ui-brand (systemBlue text tier, 对白 5.80 / 对页 5.20)
export const COLOR_OVERLAY_ACCENT_DARK = '#4a9eff'; // --ui-brand dark (对卡 5.34 / 对页 7.63)

// ==================== Status text on overlay surfaces (M3 D2 tiers) ====================
// ADR-037：状态文字档改 iOS st-* / danger 档（web-ui theme.css 同源）。
export const COLOR_STATUS_TEXT_DONE = '#1b7a3d'; // static ios-st-done（白 5.39 / page 4.83）
export const COLOR_STATUS_TEXT_NONE = '#c7001c'; // static ios-danger（白 6.10 / page 5.46）
export const COLOR_STATUS_TEXT_DONE_DARK = '#4cd07d'; // static ios-st-done-dark（surface 8.61）
export const COLOR_STATUS_TEXT_NONE_DARK = '#ff6961'; // static ios-danger-dark（surface 6.03）
