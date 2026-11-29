/**
 * @umm/web-ui 在 Douban 浮层（Shadow DOM）里的样式通道。
 *
 * 背景：内容脚本没有 Tailwind 产物，Shadow DOM 内 `:root` 不匹配、`@property` 不生效；
 * web-ui 组件依赖 Tailwind 编译后的 utilities + `--ui-*` 令牌。本模块提供：
 * 1. `toShadowCss`：把编译产物里的 `:root` / `:root[data-theme='dark']` 重宿主为
 *    `:host` / `:host([data-theme='dark'])`（与 sehuatang/styles.ts 的 uslVarsForHost 同思路）；
 * 2. `BRIDGE_CSS`：`--ui-*` ← 扩展浮层现有 `--umm-*` 令牌的桥接层（ADR-034 P2 后语义层即 iOS 派生；
 *    几何/动效取浮层更紧凑的刻度，而不是 web 页面尺寸）；
 * 3. `ensureWebuiShadowStyles`：按 ShadowRoot 幂等注入——`adoptedStyleSheets` 优先（CSP 安全），
 *    不支持时回退 `<style data-umm-webui-css>`；语言切换重挂载（X106）不会重复注入。
 *
 * 纯逻辑（无 `?inline` CSS 导入）以便 jsdom 单测直接覆盖。
 */

/** `:root` → `:host` 重宿主；dark 选择器先替换避免被普通 `:root` 规则先吃掉。 */
export function toShadowCss(css: string): string {
  return css
    .replaceAll(":root[data-theme='dark']", ":host([data-theme='dark'])")
    .replaceAll(':root[data-theme="dark"]', ':host([data-theme="dark"])')
    .replaceAll(':root', ':host');
}

/**
 * 桥接层：web-ui 组件在浮层内复用扩展既有 vibrancy 调色板。
 * 令牌缺失时保留 web-ui 默认值（`--ui-*` 由 theme.css 定义），只覆盖需要对齐的项。
 */
export const BRIDGE_CSS = `/* @umm/web-ui theme bridge for overlay shadow roots: colors resolve through the ADR-034 P2 iOS-derived --umm-* semantic layer. */
/* No Tailwind preflight inside overlays: only the box-sizing reset the component geometry depends on. */
:host,
:host *,
:host *::before,
:host *::after {
  box-sizing: border-box;
}
:host,
:host([data-theme='dark']) {
  --ui-page: var(--umm-color-surface);
  --ui-surface: var(--umm-card-bg);
  --ui-surface-2: var(--umm-color-surface-secondary);
  --ui-ink: var(--umm-color-text-primary);
  --ui-ink-soft: var(--umm-color-text-secondary);
  --ui-muted: var(--umm-color-text-muted);
  --ui-line: var(--umm-color-border);
  --ui-line-strong: var(--umm-color-border);
  --ui-control-line: var(--umm-color-border);
  --ui-brand: var(--umm-brand-accent);
  --ui-brand-hover: var(--umm-brand-accent-strong);
  --ui-brand-soft: var(--umm-brand-accent-soft);
  --ui-brand-solid: var(--umm-brand-accent);
  --ui-brand-solid-hover: var(--umm-brand-accent-strong);
  --ui-brand-solid-ink: var(--umm-on-accent);
  --ui-st-none: var(--umm-color-text-muted);
  /* ADR-034 P2: status four-state resolves through the iOS-derived semantic layer.
     wish = purple (status-wish), doing = "watching" = watched token (systemBlue),
     done = systemGreen. */
  --ui-st-wish: var(--umm-color-status-wish);
  --ui-st-doing: var(--umm-color-status-watched);
  --ui-st-done: var(--umm-color-status-done);
  --ui-success: var(--umm-success);
  --ui-success-soft: var(--umm-success-bg);
  --ui-success-ink: var(--umm-success);
  --ui-warn: var(--umm-static-amber-700, #b45309);
  --ui-warn-soft: color-mix(in srgb, var(--umm-static-amber-700, #b45309) 10%, transparent);
  --ui-warn-ink: var(--umm-static-amber-800, #92400e);
  --ui-danger: var(--umm-color-error);
  --ui-danger-soft: color-mix(in srgb, var(--umm-color-error) 10%, transparent);
  --ui-danger-ink: var(--umm-color-error);
  --ui-star: var(--umm-rating-gold-high);
  /* ADR-034 D4: geometry falls back to the web-ui scale (30/36 controls, 10/12/16
     radii) - overlays no longer tighten primitives; one product look across SPA and overlay. */
  --ui-dur-fast: 120ms;
  --ui-dur-base: 180ms;
  --ui-dur-slow: 240ms;
  --ui-ease-standard: cubic-bezier(0.25, 0.1, 0.25, 1);
  --ui-ease-emphasized: cubic-bezier(0.2, 0.9, 0.1, 1);
  --ui-ease-exit: cubic-bezier(0.4, 0, 1, 1);
  --ui-track: inset 0 0 0 1px var(--umm-color-border);
  --ui-raised: 0 1px 2px rgb(0 0 0 / 8%);
  --ui-shadow-card: 0 1px 2px rgb(0 0 0 / 6%);
  --ui-shadow-overlay: 0 8px 24px rgb(0 0 0 / 16%);
  --ui-z-overlay: 2147483000;
  --ui-z-dialog: 2147483001;
  --ui-z-toast: 2147483002;
}`;

/** web-ui 浮层 CSS 文本：由内容脚本入口用 `?inline` 提供（单测环境保持空串 → 不注入）。 */
let webuiShadowCss = '';

export function setWebuiShadowCss(css: string): void {
  webuiShadowCss = css;
}

export function getWebuiShadowCss(): string {
  return webuiShadowCss;
}

/** 已注入过的 shadow root（WeakSet：语言切换重挂载不重复注入，X106）。 */
const installedRoots = new WeakSet<ShadowRoot>();

/**
 * 幂等注入 web-ui 浮层样式到 shadow root。
 * @returns 本次是否真的注入了（已注入返回 false）。
 */
export function ensureWebuiShadowStyles(root: ShadowRoot, css: string): boolean {
  if (installedRoots.has(root)) return false;
  if (root.querySelector('style[data-umm-webui-css]')) {
    installedRoots.add(root);
    return false;
  }
  const fullCss = `${toShadowCss(css)}\n${BRIDGE_CSS}`;
  try {
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in root) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(fullCss);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      installedRoots.add(root);
      return true;
    }
  } catch {
    /* 回退到 <style> 注入 */
  }
  const style = document.createElement('style');
  style.dataset.ummWebuiCss = '1';
  style.textContent = fullCss;
  root.appendChild(style);
  installedRoots.add(root);
  return true;
}
