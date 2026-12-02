/**
 * 徽章/状态样式块（自 global.ts 拆出，2026-09-25）。
 *
 * 职责：搜索徽章、状态 chip、列表状态 —— 均消费 `var(--umm-*)` 语义令牌，
 * 零调色板字面量、零主题分支（暗色由 THEME_VARS_DARK 翻转变量实现，见 global.ts）。
 * 影评/推荐卡徽章（`.umm-status--*`）只存在于豆瓣 Shadow DOM（权威样式在
 * `scenario/douban/styles/base.css`）；此前在 ALL_STYLES 里有一份重复 payload，
 * 因 light DOM 零消费方已删除（ADR-042）。
 *
 * 组合入口仍是 global.ts 的 ALL_STYLES（顺序：主题变量表必须最先）。
 */

import { COLOR_CHIP_SHADOW, COLOR_CHIP_SHADOW_HOVER, COLOR_CHIP_BORDER } from './tokens';

/**
 * Status label styles (detail pages)
 */
export const STATUS_CHIP_STYLES = `
.umm-status-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--umm-status-chip-gap);
  flex-wrap: wrap;
  margin-top: 12px;
  padding: var(--umm-status-chip-padding-block) var(--umm-status-chip-padding-inline);
  border-radius: var(--umm-status-chip-radius);
  font-size: var(--umm-status-chip-font-size);
  font-weight: 650;
  line-height: var(--umm-status-chip-line-height);
  border: 1px solid ${COLOR_CHIP_BORDER};
  box-shadow: 0 10px 24px ${COLOR_CHIP_SHADOW};
  max-width: var(--umm-status-chip-max-inline-size);
  box-sizing: border-box;
  position: relative;
  isolation: isolate;
  mix-blend-mode: normal;
  text-shadow: 0 1px 1px rgb(0 0 0 / 0.24);
  -webkit-text-fill-color: currentColor;
  transition: transform var(--umm-dur-base) ease, box-shadow var(--umm-dur-base) ease;
}
.umm-status-chip,
.umm-status-chip > span,
.umm-status-chip > strong,
.umm-status-chip > small {
  color: inherit !important;
  -webkit-text-fill-color: currentColor !important;
}
.umm-status-chip[data-status="done"] {
  color: var(--umm-ink-done) !important;
  background: var(--umm-fill-done) !important;
  border-color: var(--umm-border-done) !important;
}
.umm-status-chip[data-status="none"] {
  color: var(--umm-ink-none) !important;
  background: var(--umm-fill-none) !important;
  border-color: var(--umm-border-none) !important;
}
.umm-status-chip[data-status="wish"] {
  color: var(--umm-ink-wish) !important;
  background: var(--umm-fill-wish) !important;
  border-color: var(--umm-border-wish) !important;
}
.umm-status-chip[data-status="doing"] {
  color: var(--umm-ink-doing) !important;
  background: var(--umm-fill-doing) !important;
  border-color: var(--umm-border-doing) !important;
}
.umm-status-chip .umm-label {
  font-weight: 700;
}
.umm-status-chip .umm-rating {
  padding: var(--umm-status-list-padding-block) var(--umm-status-list-padding-inline);
  border-radius: 999px;
  background: var(--umm-rating-bg) !important;
  color: var(--umm-rating-ink) !important;
  font-weight: 800;
  text-shadow: none;
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.1);
  -webkit-text-fill-color: var(--umm-rating-ink);
}
.umm-status-chip .umm-note {
  font-size: var(--umm-status-list-font-size);
  font-weight: 600;
  color: inherit !important;
  -webkit-text-fill-color: currentColor;
}
.umm-status-chip:hover {
  transform: translateY(-2px) scale(1.02);
  box-shadow: 0 14px 32px ${COLOR_CHIP_SHADOW_HOVER} !important;
}
`;

/**
 * List-page status marker styles (Bangumi browse lists, etc.)
 */
export const LIST_STATUS_STYLES = `
.umm-list-status {
  display: inline-flex;
  align-items: center;
  gap: var(--umm-status-list-gap);
  margin: 4px 0 0;
  padding: var(--umm-status-list-padding-block) var(--umm-status-list-padding-inline);
  border-radius: 999px;
  font-size: var(--umm-status-list-font-size);
  font-weight: 650;
  line-height: var(--umm-status-list-line-height);
  min-block-size: var(--umm-status-list-min-block-size);
  vertical-align: middle;
}
.umm-list-status[data-status="done"] {
  background: var(--umm-fill-done);
  color: var(--umm-ink-done);
  box-shadow: var(--umm-shadow-done);
}
.umm-list-status[data-status="none"] {
  background: var(--umm-fill-none);
  color: var(--umm-ink-none);
  box-shadow: var(--umm-shadow-none);
}
.umm-list-status[data-status="wish"] {
  background: var(--umm-fill-wish);
  color: var(--umm-ink-wish);
  box-shadow: var(--umm-shadow-wish);
}
.umm-list-status[data-status="doing"] {
  background: var(--umm-fill-doing);
  color: var(--umm-ink-doing);
  box-shadow: var(--umm-shadow-doing);
}
.umm-list-status .umm-rating {
  background: var(--umm-rating-bg);
  color: var(--umm-rating-ink);
  padding: 0 var(--umm-status-list-padding-inline);
  border-radius: 999px;
  font-weight: 800;
}
`;
