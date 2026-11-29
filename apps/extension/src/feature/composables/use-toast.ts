/**
 * SPA 轻提示适配层。
 *
 * 调用面保持扩展既有 API（success/error/info/loading/dismiss/toasts），**队列与渲染统一交给
 * @umm/web-ui**（`pushToast` / `dismissToast` + `UiToaster`）——这是组件库覆盖扩展 SPA 的
 * 一个行为面切片：
 * - 扩展 toast 的「标题 + 明细」映射到 web-ui 的 `title` + `message`；
 * - 错误 → tone=error（role=alert/assertive），其余 → success/info（role=status/polite），
 *   与 `@/libraries/toast-aria` 的既有契约一致（由 `toast-aria-contract.spec.ts` 钉住映射）；
 * - loading → info + sticky + duration 0（常驻，由 `dismiss(id)` 关闭）。
 */
import { dismissToast, pushToast, toasts } from '@umm/web-ui/toast/use-toast';
import type { ToastType } from '@/libraries/toast';

/** 扩展 toast 类型 → web-ui tone（error 保留打断语义；loading 只是常驻 info）。 */
export function toWebuiTone(type: ToastType): 'info' | 'success' | 'error' {
  if (type === 'error') return 'error';
  if (type === 'success') return 'success';
  return 'info';
}

function push(type: ToastType, title: string, message?: string): number {
  return pushToast(message ?? '', {
    title,
    tone: toWebuiTone(type),
    ...(type === 'loading' ? { duration: 0, sticky: true } : {}),
  });
}

export function useToast() {
  function success(title: string, message?: string) {
    push('success', title, message);
  }

  function error(title: string, message?: string) {
    push('error', title, message);
  }

  function info(title: string, message?: string) {
    push('info', title, message);
  }

  function loading(title: string, message?: string): number {
    return push('loading', title, message);
  }

  return {
    /** 只读队列（web-ui 队列，供测试/容器读取）。 */
    toasts,
    success,
    error,
    info,
    loading,
    dismiss: dismissToast,
  };
}
