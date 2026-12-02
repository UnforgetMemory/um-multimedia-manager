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

.umm-toast {
  padding: 14px 18px;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.15), 0 4px 8px rgb(0 0 0 / 0.1);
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

  font-family: inherit;
}

.umm-toast.show {
  transform: translateX(0);
  opacity: 1;
}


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

  color: inherit;
}

.umm-toast p {
  margin: 0;
  font-size: 12px;
  opacity: 0.9;
  color: inherit;
}


.umm-toast--persistent {
  min-width: 340px;
  max-width: 460px;
  padding: 16px 40px 20px 18px;
}


.umm-toast__close {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 22px;
  height: 22px;
  border: none;
  background: rgb(255 255 255 / 0.2);
  color: var(--umm-ink-on-fill, #ffffff);
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
  padding: 0;
  transition: background var(--umm-dur-base) ease;
}

.umm-toast__close:hover,
.umm-toast__close:focus-visible {
  background: rgb(255 255 255 / 0.35);
  outline: none;
}

.umm-toast__close:focus-visible {
  box-shadow: 0 0 0 2px rgb(255 255 255 / 0.6);
}


.umm-toast__progress-track {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 4px;
  background: rgb(0 0 0 / 0.15);
  overflow: hidden;
}

.umm-toast__progress-bar {
  height: 100%;
  width: 0%;
  background: rgb(255 255 255 / 0.7);
  transition: width 240ms cubic-bezier(0.25, 0.1, 0.25, 1);
  border-radius: 0 2px 2px 0;
}


@media (prefers-reduced-motion: reduce) {
  .umm-toast,
  .umm-toast * {
    transition: none;
  }
}
`;
