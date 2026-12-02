/**
 * 色花堂首帧背景预载（零 i18n/Vue 依赖的叶片模块）。
 *
 * 早期入口在 document_start 只需要这一个函数；此前从 `sehuatang-controls`
 * barrel 导入会把 barrel 里的 `t()` 依赖一起拖进 early bundle，导致整张
 * content i18n 词典被打包（ADR-113）。叶片模块让 early 只保留 tokens 依赖。
 */
import {
  COLOR_OVERLAY_SURFACE,
  COLOR_OVERLAY_SURFACE_DARK,
} from '@/entrypoints/content/styles/tokens';

const EARLY_BG_STYLE_ID = 'umm-sht-early-bg';

/**
 * 以主题表面色立即涂刷 html,body 背景（幂等更新同一 style 元素）。
 * 目的：document_start 首帧即呈现主题背景，消除「先看到站点原始背景、
 * 后跳变主题色」的闪烁；色值与 --umm-surface 同源（vibrancy/neutral-50）。
 * body 一并覆盖——Discuz 自带 body 背景，只刷 html 会被 body 盖住。
 */
export function paintSehuatangBackground(doc: Document, theme: 'dark' | 'light'): void {
  const color = theme === 'dark' ? COLOR_OVERLAY_SURFACE_DARK : COLOR_OVERLAY_SURFACE;
  let styleEl = doc.getElementById(EARLY_BG_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = EARLY_BG_STYLE_ID;
    doc.documentElement.appendChild(styleEl);
  }
  styleEl.textContent = `html, body { background: ${color} !important; }`;
}
