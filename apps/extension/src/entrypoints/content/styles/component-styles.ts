/**
 * 组件与滚动条 chrome 样式块（自 global.ts 拆出，2026-09-25）。
 *
 * 职责：通用面板/按钮/输入等组件块、NeoDB 按钮、dimmer、首页徽章、焦点环、滚动条。
 * 与 badge-styles.ts 的分界是「构件级 chrome」vs「徽章/状态族」，便于按关注点定位。
 *
 * 组合入口仍是 global.ts 的 ALL_STYLES（顺序：主题变量表必须最先）。
 */

import { COLOR_NEOGLOW_BASE, COLOR_NEOGLOW_BRIGHT, COLOR_NEOGLOW_SHADOW_1 } from './tokens';

/**
 * NeoDB push button styles
 * CANONICAL: interest.css owns the Shadow DOM styling; this is the light-DOM twin,
 * values aligned with design-tokens (solid 700-tier fills x white ink, AA).
 */
export const NEODB_BUTTON_STYLES = `
.umm-neodb-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--umm-status-list-gap);
  padding: var(--umm-status-list-padding-block) var(--umm-status-control-padding-inline);
  margin: 4px 8px 4px 0;
  font-size: var(--umm-status-control-font-size);
  font-weight: 700;
  border: 1px solid var(--umm-neodb-border, transparent);
  border-radius: var(--umm-status-control-radius);
  background: var(--umm-fill-primary);
  color: var(--umm-ink-on-fill);
  cursor: pointer;
  transition: opacity 0.15s, transform 0.15s;
  user-select: none;
  position: relative;
  z-index: 1;
  font-family: inherit;
  line-height: 1.3;
}
.umm-neodb-btn:hover {
  opacity: 0.85;
  transform: translateY(-1px);
}
.umm-neodb-btn:active {
  transform: translateY(0);
}
.umm-neodb-btn--minus {
  background: var(--umm-neodb-minus);
  color: var(--umm-ink-neodb-minus);
  box-shadow: var(--umm-shadow-neodb-minus);
}
.umm-neodb-btn--plus {
  background: var(--umm-neodb-plus);
  color: var(--umm-ink-neodb-plus);
  box-shadow: var(--umm-shadow-neodb-plus);
}
.umm-neodb-btn--original {
  background: var(--umm-neodb-original);
  color: var(--umm-ink-neodb-original);
  box-shadow: var(--umm-shadow-neodb-original);
}
.umm-neodb-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}
.umm-neodb-synced .umm-neodb-watermark {
  animation: umm-neodb-glow 2s ease-in-out 3 alternate;
  animation-fill-mode: forwards;
  color: var(--umm-neodb-glow-base) !important;
  text-shadow:
    0 0 10px var(--umm-neodb-glow-s1),
    0 0 20px var(--umm-neodb-glow-s2),
    0 0 30px var(--umm-neodb-glow-s3) !important;
}
@keyframes umm-neodb-glow {
  from {
    color: ${COLOR_NEOGLOW_BASE};
    text-shadow: 0 0 10px ${COLOR_NEOGLOW_SHADOW_1};
  }
  to {
    color: ${COLOR_NEOGLOW_BRIGHT};
    text-shadow:
      0 0 15px rgba(52, 211, 153, 0.5),
      0 0 30px rgba(52, 211, 153, 0.35),
      0 0 45px rgba(52, 211, 153, 0.25);
  }
}
@media (prefers-reduced-motion: reduce) {
  .umm-neodb-synced .umm-neodb-watermark {
    animation: none;
  }
}
`;

/**
 * Dimmer styles (Mukaku and PT sites)
 */
export const DIMMER_STYLES = `
.umm-dimmed {
  transition: opacity 180ms ease;
  opacity: 0.34;
}

.umm-dimmed:hover {
  opacity: 1;
}
`;

/**
 * Homepage badge styles
 */
export const HOMEPAGE_BADGE_STYLES = `
.umm-homepage-badge {
  position: absolute;
  top: var(--umm-status-list-padding-block);
  right: var(--umm-status-list-padding-block);
  z-index: 10;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--umm-status-badge-min-inline-size);
  min-height: var(--umm-status-badge-block-size);
  height: auto;
  padding: 0 var(--umm-status-badge-padding-inline);
  border-radius: var(--umm-status-badge-radius);
  font-size: var(--umm-status-badge-font-size);
  font-weight: 700;
  line-height: 1;
  color: white;
  pointer-events: none;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
}
.umm-homepage-badge[data-status="done"] {
  background: var(--umm-fill-done);
  color: var(--umm-ink-done);
  border: 1px solid var(--umm-border-done);
}
.umm-homepage-badge[data-status="none"] {
  background: var(--umm-fill-none);
  color: var(--umm-ink-none);
  border: 1px solid var(--umm-border-none);
}
.umm-homepage-badge[data-status="wish"] {
  background: var(--umm-fill-wish);
  color: var(--umm-ink-wish);
  border: 1px solid var(--umm-border-wish);
}
.umm-homepage-badge[data-status="doing"] {
  background: var(--umm-fill-doing);
  color: var(--umm-ink-doing);
  border: 1px solid var(--umm-border-doing);
}
`;

/**
 * Shared UI component styles (for content/ui/*.ts panel/modal)
 */
export const UI_COMPONENT_STYLES = `
.umm-panel {
  background: var(--umm-surface-raised, var(--umm-bg, #ffffff));
  border: 1px solid var(--umm-overlay-border, var(--umm-border, #d1d1d6));
  border-radius: 16px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08), 0 18px 44px -14px rgba(0, 0, 0, 0.45);
  color: var(--umm-overlay-text-primary, var(--umm-text-primary, #1c1c1e));
  transition: background-color 0.3s ease, border-color 0.3s ease, color 0.3s ease;
}
.umm-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0, 0, 0, 0.55);
  -webkit-backdrop-filter: saturate(140%) blur(2px);
  backdrop-filter: saturate(140%) blur(2px);
  /* Must clear the sehuatang floating pill (z 2147483000) — modals top everything. */
  z-index: 2147483001;
  display: flex;
  justify-content: center;
  align-items: center;
  animation: umm-overlay-in 0.16s ease-out;
}
@keyframes umm-overlay-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .umm-overlay {
    animation: none;
  }
}
.umm-panel-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--umm-overlay-text-primary, var(--umm-text-primary, #1c1c1e));
  text-align: left;
}
.umm-input {
  min-height: 36px;
  background: var(--umm-surface, var(--umm-bg-secondary, #f2f2f7));
  border: 1px solid var(--umm-border-strong, #8a8a8e);
  color: var(--umm-overlay-text-primary, var(--umm-text-primary, #1c1c1e));
  padding: 0 10px;
  border-radius: 10px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 13px;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}
.umm-input:hover {
  border-color: var(--umm-accent, var(--umm-link, #0062cc));
}
.umm-input:focus {
  border-color: var(--umm-accent, var(--umm-link, #0062cc));
}
.umm-btn {
  min-height: 36px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid transparent;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}
.umm-btn:active {
  transform: translateY(1px);
}
.umm-btn--primary {
  background: var(--umm-fill-primary, var(--umm-link, #0062cc));
  border-color: var(--umm-fill-primary, var(--umm-link, #0062cc));
  color: var(--umm-ink-on-fill, var(--umm-bg, #ffffff));
}
/* ADR-037 补正: hover 改「抬升」而非提亮实底——brightness(1.06) 在暗色 fill 上
   把白字压到 4.40:1（<4.5）。阴影不改变墨/底组合，双主题恒 AA。 */
.umm-btn--primary:hover {
  box-shadow: var(--umm-shadow-primary);
}
.umm-btn--secondary {
  background: var(--umm-surface, var(--umm-bg-secondary, #f2f2f7));
  border-color: var(--umm-border-strong, #8a8a8e);
  color: var(--umm-overlay-text-secondary, var(--umm-text-secondary, #48484a));
}
.umm-btn--secondary:hover {
  background: var(--umm-surface-hover, var(--umm-bg-secondary, #f0f0f5));
  color: var(--umm-overlay-text-primary, var(--umm-text-primary, #1c1c1e));
}
.umm-label-text {
  font-size: 13px;
  color: var(--umm-overlay-text-muted, var(--umm-text-muted, #636366));
}
/* 0–10 评分分段单选（手动添加面板）：替代原生 <select>，无系统弹层。 */
.umm-rating-pick {
  display: grid;
  grid-template-columns: repeat(11, minmax(0, 1fr));
  gap: 4px;
}
.umm-rating-pick__item {
  min-height: 36px;
  padding: 0;
  border: 1px solid var(--umm-border-strong, #8a8a8e);
  border-radius: 10px;
  background: var(--umm-surface, var(--umm-bg-secondary, #f2f2f7));
  color: var(--umm-overlay-text-secondary, var(--umm-text-secondary, #48484a));
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}
.umm-rating-pick__item:hover {
  background: var(--umm-surface-hover, var(--umm-bg-secondary, #f0f0f5));
  border-color: var(--umm-accent, var(--umm-link, #0062cc));
  color: var(--umm-overlay-text-primary, var(--umm-text-primary, #1c1c1e));
}
.umm-rating-pick__item[aria-checked='true'],
.umm-rating-pick__item[aria-checked='true']:hover {
  background: var(--umm-fill-primary, var(--umm-link, #0062cc));
  border-color: var(--umm-fill-primary, var(--umm-link, #0062cc));
  color: var(--umm-ink-on-fill, var(--umm-bg, #ffffff));
  font-weight: 700;
}
.umm-flex-col {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.umm-flex-row {
  display: flex;
  gap: 10px;
}
.umm-flex-end {
  justify-content: flex-end;
}
.umm-mt {
  margin-top: 10px;
}
`;

/**
 * Focus-visible styles (keyboard navigation)
 *
 * ADR-026 D7：本表注入**宿主页面**，故一律以「元素自身的 `umm-` 类」作为作用域。
 * 原实现为裸 `:focus-visible` + `button/a/input/select:focus-visible`，会把焦点环
 * 画到宿主页的按钮、链接、输入框乃至可滚动的 div 上（实测：宿主页 4 类元素全部
 * 命中 2px 实线环）。改后扩展 UI 仍保留焦点环，宿主页不再被改写。
 *
 * 已知残差：扩展给宿主元素打的标记类（`umm-dimmed` / `umm-viewed` / `umm-sht-*` /
 * `umm-neodb-synced`）同样满足 `[class*="umm-"]`——但那些元素本就被扩展有意改写
 * 外观，且均非可聚焦控件，影响可忽略。
 */
export const FOCUS_VISIBLE_STYLES = `
[class*="umm-"]:focus-visible {
  outline: 2px solid var(--umm-accent, var(--umm-link, #0062cc));
  outline-offset: 2px;
}

.umm-dl-trigger:focus-visible,
.umm-pill-btn:focus-visible,
.umm-island-nav-link:focus-visible,
.umm-search-submit:focus-visible,
.umm-island-submit:focus-visible,
.umm-page-link:focus-visible,
.umm-page-go:focus-visible {
  outline: 2px solid var(--umm-link, #0062cc);
  outline-offset: 2px;
}
`;

/**
 * Scrollbar styles — ADR-026 D7：同样收进 `umm-` 作用域。
 *
 * 原实现为裸 `::-webkit-scrollbar*` + `* { scrollbar-width: thin }`，会把**宿主页
 * 整站**（含 `<html>` 与所有内层滚动容器）的滚动条改成 6px 细条（实测：宿主的
 * 滚动 div 与 `documentElement` 的 `scrollbar-width` 计算值均为 `thin`）。
 * 改后仅扩展自身元素（及其后代）受影响，宿主页恢复原生滚动条。
 */
export const SCROLLBAR_STYLES = `
[class*="umm-"]::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

[class*="umm-"]::-webkit-scrollbar-track {
  background: transparent;
}

[class*="umm-"]::-webkit-scrollbar-thumb {
  background: var(--umm-border, rgba(0, 0, 0, 0.1));
  border-radius: 3px;
}

[class*="umm-"]::-webkit-scrollbar-thumb:hover {
  background: var(--umm-border-hover, rgba(0, 0, 0, 0.2));
}

[class*="umm-"] {
  scrollbar-width: thin;
  scrollbar-color: var(--umm-border, rgba(0, 0, 0, 0.1)) transparent;
}
`;
