/**
 * Shared toast notification CSS styles.
 *
 * Used by:
 * - Content script FloatingToast (injectStyles)
 * - Background __showInlineToast (injected via executeScript)
 *
 * This is the canonical source — keep both consumers in sync.
 */
export const TOAST_CORE_CSS = `
/* ── Base toast ──────────────────────────────── */
.umm-toast {
  padding: 14px 18px;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15), 0 4px 8px rgba(0, 0, 0, 0.1);
  font-size: 14px;
  min-width: 300px;
  max-width: 420px;
  transform: translateX(120%);
  opacity: 0;
  transition:
    transform 240ms cubic-bezier(0.25, 0.1, 0.25, 1),
    opacity 240ms cubic-bezier(0.25, 0.1, 0.25, 1);
  backdrop-filter: blur(8px);
  pointer-events: auto;
  position: relative;
  overflow: hidden;
  /* inherit instead of a hardcoded system stack: the toast lives in the
     page's light DOM (like every other legacy injection: neodb buttons,
     badges), so its font must follow the page/theme font like they do.
     A fixed stack previously left the toast looking like an orphan UI. */
  font-family: inherit;
}

.umm-toast.show {
  transform: translateX(0);
  opacity: 1;
}

/* Toast color contrast verification (WCAG AA ≥ 4.5:1):
 * ADR-037：底色改 iOS 反馈色实底档（web-ui theme.css 同源），渐变形状保留。
 * - Success Green (#1b7a3d → #0f5c2c) + white ink: 5.39 / 8.3 ✅
 * - Error Red (#c7001c → #8a0014) + white ink: 6.10 / 9.6 ✅
 * - Info Blue (#0066cc → #0057ad) + white ink: 5.57 / 7.08 ✅
 * - Loading Blue (#0a6fdb → #0060c7) + white ink: 4.87 / 6.00 ✅
 */
.umm-toast--success {
  background: linear-gradient(180deg, #1b7a3d, #0f5c2c);
  color: var(--umm-ink-on-fill, #ffffff);
}

.umm-toast--error {
  background: linear-gradient(180deg, #c7001c, #8a0014);
  color: var(--umm-ink-on-fill, #ffffff);
}

.umm-toast--info {
  background: linear-gradient(180deg, #0066cc 0%, #0057ad 100%);
  color: var(--umm-ink-on-fill, #ffffff);
}

.umm-toast--loading {
  background: linear-gradient(180deg, #0a6fdb 0%, #0060c7 100%);
  color: var(--umm-ink-on-fill, #ffffff);
}

.umm-toast strong {
  display: block;
  margin-bottom: 4px;
  /* Explicit color:inherit — a host page styling p or strong with its own
     color would otherwise paint the toast text directly and override the
     ink inherited from the type class, rendering it in the page's dark
     text color (reported as black toasts on neodb).  */
  color: inherit;
}

.umm-toast p {
  margin: 0;
  font-size: 12px;
  opacity: 0.9;
  color: inherit;
}

/* ── Persistent toast ────────────────────────── */
.umm-toast--persistent {
  min-width: 340px;
  max-width: 460px;
  padding: 16px 40px 20px 18px;
}

/* Ink follows the legacy theme token (--umm-ink-on-fill), like every other
   light-DOM control (neodb buttons, badges); pages without UMM injection
   fall back to white. Semantic toast backgrounds stay theme-independent
   (variant = meaning), so ink-vs-bg contrast stays AA-verified. */
.umm-toast__close {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 22px;
  height: 22px;
  border: none;
  background: rgba(255, 255, 255, 0.2);
  color: var(--umm-ink-on-fill, #ffffff);
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
  padding: 0;
  transition: background 0.2s ease;
}

.umm-toast__close:hover,
.umm-toast__close:focus-visible {
  background: rgba(255, 255, 255, 0.35);
  outline: none;
}

.umm-toast__close:focus-visible {
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.6);
}

/* ── Progress bar ────────────────────────────── */
.umm-toast__progress-track {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 4px;
  background: rgba(0, 0, 0, 0.15);
  overflow: hidden;
}

.umm-toast__progress-bar {
  height: 100%;
  width: 0%;
  background: rgba(255, 255, 255, 0.7);
  transition: width 240ms cubic-bezier(0.25, 0.1, 0.25, 1);
  border-radius: 0 2px 2px 0;
}

/* Reduced-motion guard (P-E wave): this sheet is also injected STANDALONE
   by background __showInlineToast, where the legacy ALL_STYLES unified
   guard may be absent — so the media query lives here as well. Scoped to
   .umm-toast (the extension's own element), never a bare *. */
@media (prefers-reduced-motion: reduce) {
  .umm-toast,
  .umm-toast * {
    transition: none;
  }
}
`;
