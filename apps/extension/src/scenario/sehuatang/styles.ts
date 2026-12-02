/**
 * 色花堂 overlay Shadow DOM 样式（编译期常量，零运行时拼接）。
 *
 * 收编自原运行时注入的 4 个 style 字符串（sehuatang.ts / controls / effects /
 * menu），并修复 .umm-sht-hide-viewed 运行时规则缺失（菜单 toggle 即时生效）。
 *
 * 令牌：--umm-* 变量在 light DOM 由 global.ts 定义在 html[data-umm-theme] 上，
 * shadow 内不可达——uslVarsForHost() 把同一常量源（THEME_VARS / THEME_VARS_DARK）
 * 重宿主到 :host / :host(.umm-theme--dark)，单一事实源不复制色值。
 * 组件 CSS 只消费 var(--umm-*)，**零调色板色值**（禁止一切 hex 与命名色；
 * ds:check 门禁沿用）。**豁免登记**（新增豁免须在此说明原因）：
 *   1. 纯黑阴影 `rgba(0,0,0,.25/.32)` —— 不受主题翻转影响的物理光效；
 *   2. 图片遮罩 scrim `rgba(18,20,26,.45/.72)` —— 与封面模糊配套的固定观感；
 *   3. 激活态墨叠层 `rgb(255 255 255 / 0.22)`（tab 计数胶囊）—— 叠在
 *      `--umm-fill-primary` 上的提亮层，浅深主题同值；
 *   4. `color-mix(in srgb, var(--umm-surface) 88%, transparent)` —— 令牌派生
 *      alpha（与 douban/styles/detail.css 既有模式一致），非裸色值。
 * 以上四条之外的 hex / 命名色 / 其它 rgba 一律视为违规（sehuatang-styles.spec
 * 有对应守卫）。
 *
 * 注意：本文件是模板字符串常量——注释禁止反引号（见 gotchas：反引号提前
 * 结束模板字符串导致 PARSE_ERROR）。
 *
 * CSS 模板内部不保留注释：它们会原样进入 content-script bundle（ADR-099 实测
 * 4.3 KiB）。章节说明保留在 TS JSDoc，运行时只发 CSS 声明。
 */

import { THEME_VARS, THEME_VARS_DARK } from '@/entrypoints/content/styles/global';
import { STATUS_GEOMETRY_CSS } from '@/entrypoints/content/styles/status-geometry';

/** 把 light-DOM 的 html 作用域变量表重宿主到 shadow :host（单一事实源，零色值复制）。 */
/**
 * 色花堂暗面 compat 覆盖（ADR-044）。
 *
 * THEME_VARS_DARK 已并入 iOS 中性 Grouped（legacy 注入层用），但色花堂浮层的暗面观感是
 * ADR-036 P2 面板裁决锁定的 Vibrancy 档（#1f2531/#262d3b + 蓝灰文字）；两者共享同一份
 * THEME_VARS，故在 :host 上再追加这一层，把色花堂的暗面值**精确**还原（同选择器、后出现
 * ⇒ 层叠胜出）。值由 sehuatang-styles.spec 钉死，改这里必须同时改 ADR-036 记录。
 */
const SEHUATANG_DARK_COMPAT = `
:host(.umm-theme--dark) {
  --umm-surface-raised: #1f2531;
  --umm-surface-hover: #262d3b;
  --umm-overlay-text-secondary: #a9b4c6;
  --umm-overlay-text-muted: #8b98ad;
}
`;

export function uslVarsForHost(): string {
  const light = THEME_VARS.replace(/^\s*html\s*\{/m, ':host {');
  const dark = THEME_VARS_DARK.replace(
    /html\[data-umm-theme="dark"\]\s*\{/,
    ':host(.umm-theme--dark) {',
  );
  return `${light}\n${dark}\n${SEHUATANG_DARK_COMPAT}\n:host {\n${STATUS_GEOMETRY_CSS}\n}`;
}

/** 网格与卡片（原 sehuatang.ts injectStyles）。导出供样式 spec 断言。 */
export const GRID_CSS = `
.umm-sht-shell { display: flex; flex-direction: column; min-height: 100%; background: var(--umm-surface); transition: background-color var(--umm-dur-slower) ease; }

.umm-sht-shell :is(a, button, input, select, textarea, [role='button']):focus-visible {
  outline: 2px solid var(--umm-accent);
  outline-offset: 2px;
}

.umm-sht-shell--island { padding-bottom: calc(72px + env(safe-area-inset-bottom, 0px)); }
.umm-preview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: clamp(14px, 2vw, 25px); padding: clamp(14px, 2.5vw, 28px); background: var(--umm-surface); transition: background-color var(--umm-dur-slower) ease; }
.umm-card { background: var(--umm-surface-raised); border-radius: var(--umm-radius-md, 10px); border: 1px solid var(--umm-overlay-border); overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 4px 15px rgb(0 0 0 / 0.25); transition: transform var(--umm-dur-slower) ease, box-shadow var(--umm-dur-slower) ease, background-color var(--umm-dur-slower) ease, border-color var(--umm-dur-slower) ease, opacity 0.18s ease; }
.umm-card:hover { transform: translateY(-4px); box-shadow: 0 10px 24px rgb(0 0 0 / 0.32); }

.umm-card.umm-viewed { opacity: 0.5; }
.umm-card.umm-viewed:hover { opacity: 1; }

.umm-sht-dim-batch .umm-card, .umm-sht-dim-batch .umm-card .umm-card-image img { transition: none; }
.umm-card-image { aspect-ratio: 16/10; background: var(--umm-surface-hover); overflow: hidden; }
.umm-card-image img { width: 100%; height: 100%; object-fit: cover; cursor: pointer; }
.umm-card-content { padding: clamp(10px, 1.4vw, 15px); display: flex; flex-direction: column; flex-grow: 1; gap: 4px; }
.umm-card-title { margin: 0; }
.umm-card-title a { color: var(--umm-overlay-text-primary); text-decoration: none; font-size: 16px; font-weight: 600; transition: color var(--umm-dur-fast) ease; }
.umm-card-title a:hover { color: var(--umm-accent); }
.umm-card-meta { margin: 0; color: var(--umm-overlay-text-muted); font-size: var(--umm-font-caption); }
.umm-card-links { margin-top: auto; display: flex; justify-content: flex-end; gap: 15px; padding-top: 10px; }
.umm-magnet-link { font-size: 20px; padding: 6px 12px; border-radius: 8px; text-decoration: none; background: var(--umm-fill-wish); color: var(--umm-ink-wish); border: 1px solid var(--umm-border-wish); transition: box-shadow var(--umm-dur-fast) ease, transform var(--umm-dur-fast) ease; }

.umm-magnet-link:hover { box-shadow: var(--umm-shadow-wish), 0 3px 10px rgb(0 0 0 / 0.18); transform: translateY(-1px); }
.umm-magnet-link.umm-sht-copied { animation: umm-sht-copied-pop 0.6s var(--umm-ease-spring); }
@keyframes umm-sht-copied-pop { 0% { transform: scale(1); } 40% { transform: scale(1.28); } 100% { transform: scale(1); } }

.umm-sht-skel-line { height: 0.9em; border-radius: 6px; background: var(--umm-surface-hover); }
@keyframes umm-sht-skel-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
.umm-card.umm-sht-skel { animation: umm-sht-skel-pulse 1.6s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .umm-card.umm-sht-skel { animation: none; } }
`;

/** 控件（原 sehuatang-controls.ts injectControlsStyles）：header 双行 + 面包屑/选项卡/分页/悬浮栏。 */
export const CONTROLS_CSS = `
:host {

  --umm-font-caption: 12px;
  --umm-font-body: 14px;
  --umm-radius-md: 10px;
}
.umm-sehuatang-header, .umm-sht-floatbar {
  --umm-pad-x: clamp(14px, 2.5vw, 32px);

  --umm-pad-y: clamp(6px, 0.9vw, 12px);
  --umm-gap: clamp(6px, 1vw, 12px);
}
.umm-sehuatang-header { position: sticky; top: 0; z-index: 50; display: flex; flex-direction: column; gap: var(--umm-gap); padding: var(--umm-pad-y) var(--umm-pad-x); background: var(--umm-surface); border-bottom: 1px solid var(--umm-overlay-border); color: var(--umm-overlay-text-primary); transition: background-color var(--umm-dur-slower) ease, color var(--umm-dur-slower) ease, border-color var(--umm-dur-slower) ease; }
.umm-sht-row { display: flex; align-items: center; flex-wrap: wrap; gap: var(--umm-gap); min-width: 0; }

.umm-sht-row--context { display: grid; grid-template-columns: 1fr auto 1fr; }
.umm-sht-row--context > * { min-width: 0; }
.umm-sht-row--context > :last-child { justify-self: end; }

.umm-sht-center { display: flex; align-items: center; justify-content: center; gap: 6px; }
.umm-sht-row--nav { justify-content: space-between; }

.umm-sht-stat-area { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-left: auto; min-width: 0; }
.umm-header-info, .umm-sht-stats { display: inline-flex; align-items: center; min-block-size: var(--umm-status-list-min-block-size); padding: var(--umm-status-list-padding-block) var(--umm-status-list-padding-inline); border-radius: var(--umm-status-control-radius); border: 1px solid var(--umm-overlay-border); background: var(--umm-surface-raised); color: var(--umm-overlay-text-muted); font-size: var(--umm-status-list-font-size); font-weight: 500; white-space: nowrap; }

.umm-sht-context { color: var(--umm-overlay-text-muted); font-size: var(--umm-font-caption); font-weight: 500; min-width: 0; }
.umm-sht-breadcrumb { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: var(--umm-font-caption); min-width: 0; }
.umm-sht-crumb { color: var(--umm-accent); text-decoration: none; transition: color var(--umm-dur-fast) ease; }
.umm-sht-crumb:hover { color: var(--umm-overlay-text-primary); text-decoration: underline; }
.umm-sht-crumb--current { color: var(--umm-overlay-text-secondary); font-weight: 600; }
.umm-sht-crumb-sep { color: var(--umm-overlay-text-muted); opacity: 0.6; }
.umm-sht-tabs { display: flex; flex: 1 1 auto; min-width: 0; gap: 8px; overflow-x: auto; scrollbar-width: thin; }
.umm-sht-tab { display: inline-flex; align-items: center; gap: var(--umm-status-list-gap); padding: var(--umm-status-list-padding-block) var(--umm-status-control-padding-inline); border-radius: 999px; border: 1px solid var(--umm-border-strong); background: var(--umm-surface-raised); color: var(--umm-overlay-text-secondary); text-decoration: none; font-size: var(--umm-status-control-font-size); transition: background-color var(--umm-dur-fast) ease, border-color var(--umm-dur-fast) ease, color var(--umm-dur-fast) ease; }
.umm-sht-tab:hover { border-color: var(--umm-accent); color: var(--umm-overlay-text-primary); }
.umm-sht-tab--active { background: var(--umm-fill-primary); border-color: transparent; color: var(--umm-ink-on-fill); font-weight: 700; }
.umm-sht-tab-count { display: inline-flex; align-items: center; min-block-size: var(--umm-status-list-min-block-size); box-sizing: border-box; font-size: var(--umm-status-badge-font-size); color: var(--umm-overlay-text-muted); background: var(--umm-surface-hover); border-radius: 999px; padding: var(--umm-status-list-padding-block) var(--umm-status-badge-padding-inline); transition: background-color var(--umm-dur-fast) ease, color var(--umm-dur-fast) ease; }
.umm-sht-tab--active .umm-sht-tab-count { color: var(--umm-ink-on-fill); background: rgb(255 255 255 / 0.22); }
.umm-copy-btn { background: var(--umm-fill-primary); color: var(--umm-ink-on-fill); border: none; min-block-size: var(--umm-status-control-min-block-size); padding: 0 var(--umm-status-control-padding-inline); border-radius: var(--umm-status-control-radius); cursor: pointer; font-weight: 700; font-size: var(--umm-status-control-font-size); box-shadow: var(--umm-shadow-primary); transition: opacity var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease, color var(--umm-dur-slower) ease, box-shadow var(--umm-dur-slower) ease; }
.umm-copy-btn:not(:disabled):hover { box-shadow: var(--umm-shadow-primary), 0 3px 10px rgb(0 0 0 / 18%); transform: translateY(-1px); }
.umm-copy-btn:disabled { background: var(--umm-surface-hover); color: var(--umm-overlay-text-muted); box-shadow: none; cursor: default; }
.umm-sht-action { display: inline-flex; align-items: center; min-block-size: var(--umm-status-control-min-block-size); padding: 0 var(--umm-status-control-padding-inline); border-radius: var(--umm-status-control-radius); border: 1px solid var(--umm-border-strong); background: var(--umm-surface-raised); color: var(--umm-overlay-text-secondary); font-size: var(--umm-status-control-font-size); cursor: pointer; text-decoration: none; transition: border-color var(--umm-dur-fast) ease, color var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease; }
.umm-sht-action:hover { border-color: var(--umm-accent); color: var(--umm-overlay-text-primary); }
.umm-sht-searchbox { display: flex; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 0; }
.umm-sht-search-input { width: clamp(110px, 15vw, 220px); min-block-size: var(--umm-status-control-min-block-size); height: auto; padding: 0 var(--umm-status-list-padding-inline); border-radius: var(--umm-status-control-radius); border: 1px solid var(--umm-border-strong); background: var(--umm-surface); color: var(--umm-overlay-text-primary); font-size: var(--umm-status-control-font-size); transition: border-color var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease, color var(--umm-dur-slower) ease; }
.umm-sht-search-input::placeholder { color: var(--umm-overlay-text-muted); }
.umm-sht-search-input:focus { outline: none; border-color: var(--umm-accent); }
.umm-sht-search-btn { padding: 0 10px; }
.umm-sht-pager { display: flex; align-items: center; gap: 6px; font-size: var(--umm-font-body); color: var(--umm-overlay-text-secondary); }
.umm-sht-pg-nav, .umm-sht-pg-page { display: inline-flex; align-items: center; justify-content: center; min-width: var(--umm-status-control-min-block-size); min-block-size: var(--umm-status-control-min-block-size); padding: 0 var(--umm-status-list-padding-inline); border-radius: var(--umm-status-control-radius); border: 1px solid var(--umm-border-strong); background: var(--umm-surface-raised); color: var(--umm-overlay-text-secondary); text-decoration: none; transition: border-color var(--umm-dur-fast) ease, color var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease; }
.umm-sht-pg-nav:hover, .umm-sht-pg-page:hover { border-color: var(--umm-accent); color: var(--umm-overlay-text-primary); }
.umm-sht-pg-nav--disabled { opacity: 0.4; pointer-events: none; }
.umm-sht-pg-page--current { background: var(--umm-fill-primary); border-color: transparent; color: var(--umm-ink-on-fill); font-weight: 700; }
.umm-sht-pg-gap { color: var(--umm-overlay-text-muted); padding: 0 2px; }
.umm-sht-pg-jump { width: clamp(44px, 5vw, 64px); min-block-size: var(--umm-status-control-min-block-size); border-radius: var(--umm-status-control-radius); border: 1px solid var(--umm-border-strong); background: var(--umm-surface); color: var(--umm-overlay-text-primary); text-align: center; font-size: var(--umm-status-control-font-size); transition: border-color var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease, color var(--umm-dur-slower) ease; }
.umm-sht-pg-jump:focus { outline: none; border-color: var(--umm-accent); }
.umm-sht-pg-total { color: var(--umm-overlay-text-muted); font-size: var(--umm-font-caption); white-space: nowrap; }

.umm-sht-floatbar { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 6px clamp(10px, 1.5vw, 14px); border-radius: 999px; background: color-mix(in srgb, var(--umm-surface) 88%, transparent); border: 1px solid var(--umm-overlay-border); box-shadow: 0 8px 24px rgb(0 0 0 / 0.25); backdrop-filter: blur(12px); z-index: 2147483000; max-width: 96vw; overflow-x: clip; transition: background-color var(--umm-dur-slower) ease, border-color var(--umm-dur-slower) ease; }

.umm-sht-floatbar .umm-sht-action, .umm-sht-floatbar .umm-sht-search-input, .umm-sht-floatbar .umm-sht-pg-nav, .umm-sht-floatbar .umm-sht-pg-page, .umm-sht-floatbar .umm-sht-pg-jump { border-radius: 999px; }

.umm-sht-floatbar .umm-sht-pager { flex-wrap: nowrap; gap: var(--umm-status-list-gap); }

.umm-sht-floatbar :focus-visible { outline: 2px solid var(--umm-accent); outline-offset: 2px; }

.umm-sht-floatbar .umm-sht-search-input { width: clamp(96px, 12vw, 160px); transition: width var(--umm-dur-slow) ease, border-color var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease; }
.umm-sht-floatbar .umm-sht-search-input:focus { width: clamp(140px, 26vw, 240px); }

.umm-sht-island-stage { position: relative; display: flex; align-items: center; justify-content: center; min-width: clamp(172px, 26vw, 240px); }
.umm-sht-island-stage > * { transition: opacity 0.28s ease, transform 0.38s cubic-bezier(0.34, 1.3, 0.64, 1); }
.umm-sht-island-stage > [data-umm-slot="active"] { position: relative; visibility: visible; opacity: 1; transform: translateY(0) scale(1); transition: opacity 0.28s ease, transform 0.38s cubic-bezier(0.34, 1.3, 0.64, 1), visibility 0s linear 0s; }

.umm-sht-island-stage > [data-umm-slot="hidden-up"] { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; visibility: hidden; opacity: 0; transform: translateY(-140%) scale(0.9); pointer-events: none; transition: opacity 0.28s ease, transform 0.38s cubic-bezier(0.34, 1.3, 0.64, 1), visibility 0s linear 0.38s; }
.umm-sht-island-stage > [data-umm-slot="hidden-down"] { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; visibility: hidden; opacity: 0; transform: translateY(140%) scale(0.9); pointer-events: none; transition: opacity 0.28s ease, transform 0.38s cubic-bezier(0.34, 1.3, 0.64, 1), visibility 0s linear 0.38s; }

.umm-sht-island-switch { display: inline-flex; align-items: center; justify-content: center; width: var(--umm-status-control-min-block-size); height: var(--umm-status-control-min-block-size); min-block-size: var(--umm-status-control-min-block-size); padding: 0; border-radius: 999px; border: 1px solid var(--umm-border-strong); background: var(--umm-surface-raised); color: var(--umm-overlay-text-secondary); font-size: var(--umm-status-control-font-size); cursor: pointer; transition: border-color var(--umm-dur-fast) ease, color var(--umm-dur-fast) ease; }
.umm-sht-island-switch:hover { border-color: var(--umm-accent); color: var(--umm-overlay-text-primary); }
@media (prefers-reduced-motion: reduce) {
  .umm-sht-island-stage > * { transition: none; }
}

@media (max-width: 640px) {
  .umm-sht-floatbar .umm-sht-pg-total, .umm-sht-floatbar .umm-sht-pg-jump { display: none; }
}
`;

/** 动效（原 sehuatang-effects.ts injectEffectsStyles）：模糊揭示 + 已看灰度 + 入场级联 + 悬浮栏入场。 */
export const EFFECTS_CSS = `
.umm-card-image { position: relative; }
.umm-card .umm-card-image img { filter: blur(14px) saturate(0.85); transform: scale(1.08); transition: filter 0.5s cubic-bezier(0.22, 1, 0.36, 1), transform 0.5s cubic-bezier(0.22, 1, 0.36, 1); }
.umm-card:not(.umm-sht-revealed):hover .umm-card-image img { transform: scale(1.08); }
.umm-card.umm-sht-revealed .umm-card-image img { filter: blur(0) saturate(1); transform: scale(1); }
.umm-card.umm-sht-revealed:hover .umm-card-image img { transform: scale(1.05); }
.umm-card.umm-viewed .umm-card-image img { filter: grayscale(55%) saturate(0.45) blur(14px); }

.umm-card.umm-viewed .umm-card-image img { transition-duration: 0.22s; }
.umm-card.umm-viewed.umm-sht-revealed .umm-card-image img { filter: grayscale(0%) saturate(1); }
.umm-card-image::after { content: ""; position: absolute; inset: 0; background: linear-gradient(160deg, rgb(18 20 26 / 0.45), rgb(18 20 26 / 0.72)); opacity: 1; transition: opacity 0.5s cubic-bezier(0.22, 1, 0.36, 1); pointer-events: none; }
.umm-card.umm-sht-revealed .umm-card-image::after { opacity: 0; }
@keyframes umm-sht-card-in { from { opacity: 0; transform: translateY(26px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
.umm-card.umm-sht-enter { animation: umm-sht-card-in 0.55s cubic-bezier(0.22, 1.2, 0.36, 1) backwards; }
@keyframes umm-sht-float-in { from { opacity: 0; transform: translate(-50%, 28px) scale(0.92); } to { opacity: 1; transform: translate(-50%, 0) scale(1); } }
.umm-sht-floatbar { animation: umm-sht-float-in 0.65s var(--umm-ease-spring) backwards; }
@media (prefers-reduced-motion: reduce) {
  .umm-card.umm-sht-enter, .umm-sht-floatbar, .umm-magnet-link.umm-sht-copied { animation: none; }
  .umm-card .umm-card-image img, .umm-card-image::after { transition: none; }
  .umm-card { transition: none; }
  .umm-card:hover { transform: none; }
}
`;

/**
 * 搜索页（pg_search）结果卡片（无封面/无磁力，纯文本条目）。
 *
 * 与列表页 .umm-card 同款视觉语言：hover 浮起、阴影、令牌背景、.umm-viewed
 * dimmer；卡片结构差异：左对齐文本布局（无 16/10 封面占位），标题用
 * h3 > a 直链。「所在版块」字段（"求片问答悬赏区" 等）不提取不渲染——
 * 与原需求「无用的分区的优化自动隐藏」一致。
 */
export const SEARCH_CSS = `
.umm-sht-search-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr)); gap: clamp(14px, 2vw, 25px); padding: clamp(14px, 2.5vw, 28px); }
.umm-sht-search-card { padding: clamp(12px, 1.6vw, 18px); }
.umm-sht-search-body { display: flex; flex-direction: column; gap: 8px; }
.umm-sht-search-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; }
.umm-sht-search-title a { color: var(--umm-overlay-text-primary); text-decoration: none; transition: color var(--umm-dur-fast) ease; }
.umm-sht-search-title a:hover { color: var(--umm-accent); }
.umm-sht-search-meta { margin: 0; color: var(--umm-overlay-text-muted); font-size: var(--umm-font-caption); }
.umm-sht-search-preview { margin: 0; color: var(--umm-overlay-text-secondary); font-size: var(--umm-font-body); font-style: italic; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.umm-sht-search-foot { margin: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--umm-overlay-text-muted); font-size: 11px; }
.umm-sht-search-when { font-variant-numeric: tabular-nums; }
.umm-sht-search-author { color: var(--umm-overlay-text-secondary); }
`;

/**
 * 首页（pg_index）分区网格（list-style 分组 + 子版块卡片）。
 *
 * 与列表页 .umm-card 同款视觉语言（hover 浮起、阴影、令牌背景），但更轻量
 * （无封面、无磁力、不可 dimmer——子版块是导航，不是观看记录载体）。
 * 卡片 a 链接充当整卡可点击区（覆盖图标/名称/meta/最后发表），省去逐行
 * 监听器。
 */
export const HOME_CSS = `
.umm-sht-home-section { display: flex; flex-direction: column; gap: var(--umm-gap, 12px); padding: clamp(10px, 1.4vw, 18px) clamp(14px, 2.5vw, 28px) 0; }
.umm-sht-home-cat { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 700; color: var(--umm-overlay-text-primary); padding: 4px 2px; border-bottom: 1px solid var(--umm-overlay-border); }
.umm-sht-home-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: clamp(10px, 1.4vw, 16px); }
.umm-sht-home-card { padding: 0; }
.umm-sht-home-card .umm-sht-home-link { display: grid; grid-template-columns: 44px 1fr; gap: clamp(10px, 1.4vw, 14px); align-items: flex-start; padding: clamp(10px, 1.4vw, 14px); color: inherit; text-decoration: none; }
.umm-sht-home-icon { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 10px; background: var(--umm-surface-hover); overflow: hidden; flex-shrink: 0; }
.umm-sht-home-icon img { width: 28px; height: 28px; object-fit: contain; }
.umm-sht-home-icon.is-new { background: var(--umm-fill-wish); }
.umm-sht-home-body { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.umm-sht-home-name { color: var(--umm-overlay-text-primary); font-size: var(--umm-font-body); font-weight: 600; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color var(--umm-dur-fast) ease; }
.umm-sht-home-link:hover .umm-sht-home-name { color: var(--umm-accent); }
.umm-sht-home-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--umm-overlay-text-muted); font-size: 11px; }
.umm-sht-home-pill { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; background: var(--umm-fill-primary); color: var(--umm-ink-on-fill); font-weight: 700; font-size: 11px; }
.umm-sht-home-last { color: var(--umm-overlay-text-muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

/**
 * 风控页（年龄门）——任意路径可返回的站点的风控文档，视觉重建（点击委托
 * 原按钮，见 app-risk.ts）。居中单列面板：域名大字 + 主/次进入按钮 +
 * 分隔线 + 警告块。文本全部透传站点原文（中英双语由站点提供，零 i18n 键）。
 */
export const RISK_CSS = `
.umm-sht-shell--risk { align-items: center; justify-content: center; padding: clamp(20px, 4vw, 48px) clamp(16px, 3vw, 32px); }
.umm-sht-risk-panel { width: 100%; max-width: 560px; display: flex; flex-direction: column; }
.umm-sht-risk-domain { text-align: center; font-size: 24px; font-weight: 900; letter-spacing: 0.04em; color: var(--umm-overlay-text-primary); padding: 4px 0 20px; }
.umm-sht-risk-enter { display: block; width: 100%; margin: 0 0 12px; padding: 15px 20px; border-radius: var(--umm-radius-md, 10px); border: 1px solid transparent; font-size: 16px; font-weight: 600; line-height: 1.4; text-align: center; cursor: pointer; font-family: inherit; transition: opacity var(--umm-dur-fast) ease, border-color var(--umm-dur-fast) ease, color var(--umm-dur-fast) ease, background-color var(--umm-dur-slower) ease; }
.umm-sht-risk-enter--primary { background: var(--umm-fill-primary); color: var(--umm-ink-on-fill); box-shadow: var(--umm-shadow-primary); }
.umm-sht-risk-enter--primary:hover { box-shadow: var(--umm-shadow-primary), 0 3px 10px rgb(0 0 0 / 18%); transform: translateY(-1px); }
.umm-sht-risk-enter--secondary { background: var(--umm-surface-raised); color: var(--umm-overlay-text-secondary); border-color: var(--umm-border-strong); }
.umm-sht-risk-enter--secondary:hover { border-color: var(--umm-accent); color: var(--umm-overlay-text-primary); }
.umm-sht-risk-line { height: 1px; background: var(--umm-overlay-border); margin: 14px 0; }
.umm-sht-risk-warn-title { margin: 0; text-align: center; font-size: 16px; font-weight: 700; color: var(--umm-overlay-text-primary); padding: 2px 0 8px; }
.umm-sht-risk-warn { margin: 0; padding: 4px 0; text-align: center; line-height: 1.9; font-size: 13px; color: var(--umm-overlay-text-secondary); }
`;

/**
 * 列表页「全部已看过」空态（hide ON 且无可见条目）：flex:1 撑满 shell 剩余
 * 高度并居中（shell min-height 100%），eye-off 大插图 + 标题/提示双行。
 * 入场动画与骨架/浮岛同款 reduced-motion 守卫。
 */
export const EMPTY_CSS = `
.umm-sht-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: clamp(32px, 6vw, 72px) clamp(16px, 3vw, 32px); text-align: center; animation: umm-sht-empty-in 0.5s cubic-bezier(0.22, 1, 0.36, 1) backwards; }
.umm-sht-empty svg { width: clamp(104px, 22vw, 148px); height: auto; }
.umm-sht-empty-title { margin: 0; color: var(--umm-overlay-text-primary); font-size: 16px; font-weight: 700; }
.umm-sht-empty-hint { margin: 0; color: var(--umm-overlay-text-muted); font-size: 13px; }
@keyframes umm-sht-empty-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) { .umm-sht-empty { animation: none; } }
`;

/**
 * 完整 overlay 样式表：usl 变量（:host 双主题）+ 网格 + 控件 + 动效 + 首页 + 搜索 + 风控 + 空态。
 * 菜单面板样式不进本表——菜单是 light-DOM .umm-overlay 组件（z 高于 overlay
 * host），样式由 global.ts 组件表与 sehuatang-menu.ts 自带注入负责。
 */
export const SEHUATANG_OVERLAY_CSS = `
${uslVarsForHost()}

${GRID_CSS}

${CONTROLS_CSS}

${EFFECTS_CSS}

${HOME_CSS}

${SEARCH_CSS}

${RISK_CSS}

${EMPTY_CSS}
`;
