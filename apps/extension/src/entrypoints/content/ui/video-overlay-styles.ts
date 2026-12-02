/**
 * Shared video-overlay style templates (bilibili ↔ youtube, audit §2.1 T18).
 *
 * Split out of video-overlay.ts (was 861L) — pure string builders parameterized
 * by theme vars + site colors/font. No DOM access, no side effects at module level.
 *
 * Status codes: 0=NONE, 1=WISHLIST, 2=DONE, 3=DOING
 */

import {
  STATUS_COLORS as COLORS,
  STATUS_LABELS as LABELS,
  STATUS_TEXT_COLORS_DARK as DARK_TEXT,
} from './video-overlay-pure';

/** Theme color set. The legacy `muted` field was never read — dropped. */
export interface ThemeVars {
  card: string;
  fg: string;
  border: string;
  overlay: string;
  bbg: string;
  mutedFg: string;
  ratingBtnBg: string;
  ratingBtnFg: string;
}

function css(parts: string[]): string {
  return parts.join(';') + ';';
}

export function sBtnFloat(_t: ThemeVars, s: number, fontFamily: string): string {
  return css([
    'position:fixed',
    'left:var(--umm-status-fab-offset,clamp(12px,calc(10px + 0.3vw),24px))',
    'top:50%',
    'transform:translateY(-50%)',
    'z-index:2147483647',
    'width:var(--umm-status-fab-size,clamp(44px,calc(40px + 0.55vw),56px))',
    'height:var(--umm-status-fab-size,clamp(44px,calc(40px + 0.55vw),56px))',
    'border-radius:var(--umm-status-control-radius,12px)',
    'background:' + COLORS[s],
    'color:var(--umm-ink-on-fill,#fff)',
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'justify-content:center',
    'cursor:pointer',
    'border:none',
    'padding:0',
    'font-size:var(--umm-status-fab-font-size,11px)',
    'font-weight:' + (s === 2 ? '800' : '700'),
    'font-family:' + fontFamily,
    'box-shadow:' +
      (s > 0
        ? '0 4px 16px ' + COLORS[s] + '66,0 2px 6px rgb(0 0 0 / 0.2)'
        : '0 3px 14px rgb(0 0 0 / 0.25)'),
    'transition:background 240ms cubic-bezier(0.25,0.1,0.25,1),transform 180ms cubic-bezier(0.25,0.1,0.25,1),box-shadow 240ms cubic-bezier(0.25,0.1,0.25,1)',
    'user-select:none',
    'line-height:1.2',
  ]);
}

export function sBadge(t: ThemeVars, s: number, isDark: boolean): string {
  // ADR-040：深色宿主卡上的徽章文字走 iOS dark status 文字档（fill 档在深卡上不达 AA）。
  const statusColor = isDark ? (DARK_TEXT[s] ?? DARK_TEXT[0]) : COLORS[s];
  return css([
    'position:absolute',
    'top:calc(-1 * var(--umm-status-badge-padding-inline,5px))',
    'right:calc(-1 * var(--umm-status-badge-padding-inline,5px))',
    'background:' + t.card,
    'color:' + statusColor,
    'border-radius:var(--umm-status-badge-radius,8px)',
    'padding:0 var(--umm-status-badge-padding-inline,5px)',
    'font-size:var(--umm-status-badge-font-size,11px)',
    'font-weight:' + (isDark ? '700' : '800'),
    'line-height:18px',
    'box-shadow:0 1px 4px rgb(0 0 0 / 0.2)',
    'border:1.5px solid ' + statusColor,
  ]);
}

export function sOverlay(t: ThemeVars, fontFamily: string): string {
  return css([
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'background:' + t.overlay,
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'font-family:' + fontFamily,
  ]);
}

export function sCard(t: ThemeVars): string {
  return css([
    'background:' + t.card,
    'border-radius:16px',
    'padding:24px',
    'width:var(--umm-status-overlay-card-width,clamp(300px,26vw,520px))',
    'max-width:calc(100vw - 24px)',
    'max-height:calc(100vh - 24px)',
    'overflow:auto',
    'box-sizing:border-box',
    'box-shadow:0 8px 32px rgb(0 0 0 / 0.25)',
    'color:' + t.fg,
  ]);
}

export function sTitle(): string {
  return 'font-size:16px;font-weight:700;margin-bottom:16px;';
}

export function sStatusBtn(idx: number, cur: number, isDark: boolean): string {
  const active = cur === idx;
  const label = LABELS[idx] ?? '';
  // 非激活态文字/描边在深卡上走 iOS dark 文字档（fill 档在 #2a2a3e 上仅 2.4–3.5:1）。
  const accent = isDark ? (DARK_TEXT[idx] ?? DARK_TEXT[0]) : COLORS[idx];
  return css([
    'flex:1',
    'min-width:' +
      (label.length > 2
        ? 'var(--umm-status-button-wide-inline,clamp(60px,calc(54px + 0.65vw),84px))'
        : 'var(--umm-status-button-min-inline,clamp(44px,calc(40px + 0.5vw),64px))'),
    'padding:var(--umm-status-button-padding-block,clamp(8px,calc(7px + 0.12vw),12px)) 0',
    'border:2px solid ' + (active ? COLORS[idx] : accent),
    'border-radius:var(--umm-status-control-radius,10px)',
    'cursor:pointer',
    'font-size:var(--umm-status-control-font-size,13px)',
    'font-weight:700',
    'font-family:inherit',
    'transition:background-color 120ms,color 120ms,opacity 120ms',
    'background:' + (active ? COLORS[idx] : 'transparent'),
    'color:' + (active ? 'var(--umm-ink-on-fill,#fff)' : accent),
    'opacity:' + (active ? '1' : '0.85'),
  ]);
}

export function sSectionRow(): string {
  return 'display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;';
}

export function sRatingLabel(t: ThemeVars): string {
  return 'font-size:13px;color:' + t.mutedFg + ';margin-bottom:6px;font-weight:600;';
}

export function sRatingBtn(t: ThemeVars, v: number, cur: number): string {
  const active = v === cur;
  return css([
    'width:var(--umm-status-rating-inline,clamp(40px,calc(36px + 0.28vw),52px))',
    'height:var(--umm-status-rating-block,clamp(32px,calc(30px + 0.2vw),40px))',
    'border:none',
    'border-radius:var(--umm-status-control-radius,6px)',
    'cursor:pointer',
    'font-size:var(--umm-status-rating-font-size,12px)',
    'font-weight:700',
    'font-family:inherit',
    'background:' + (active ? COLORS[2] : t.ratingBtnBg),
    'color:' + (active ? 'var(--umm-ink-on-fill,#fff)' : t.ratingBtnFg),
    'transition:background-color 0.1s,color 0.1s,opacity 0.1s',
    'opacity:' + (active ? '1' : '0.85'),
  ]);
}

export function sActionRow(): string {
  return 'display:flex;gap:8px;';
}

export function sCancelBtn(t: ThemeVars): string {
  return css([
    'flex:1',
    'padding:10px 0',
    'border:1px solid ' + t.border,
    'border-radius:10px',
    'cursor:pointer',
    'font-size:14px',
    'font-weight:600',
    'font-family:inherit',
    'background:' + t.bbg,
    'color:' + t.fg,
  ]);
}

export function sSaveBtn(s: number): string {
  return css([
    'flex:1',
    'padding:10px 0',
    'border:none',
    'border-radius:10px',
    'cursor:pointer',
    'font-size:14px',
    'font-weight:600',
    'font-family:inherit',
    'color:var(--umm-ink-on-fill,#fff)',
    'background:' + COLORS[s],
  ]);
}

export function sRatingGrid(): string {
  return 'display:flex;flex-wrap:wrap;gap:4px;';
}

export function sRatingSection(show: boolean): string {
  return 'display:' + (show ? 'block' : 'none') + ';margin-bottom:16px;';
}
