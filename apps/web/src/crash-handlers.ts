/**
 * 全局错误上报与「崩溃界面」的接线（从 main.ts 抽出，便于单测）。
 *
 * 问题：web 应用此前**没有任何全局错误处理**——没有 `app.config.errorHandler`，
 * 也没有 `onErrorCaptured`。组件渲染期抛错时 Vue 会在控制台打一行、然后**卸载该组件树**，
 * 用户看到的是白屏（或半截页面），完全不知道发生了什么、也无从恢复。
 *
 * 这里做两件事：
 * 1. `app.config.errorHandler`：捕获渲染/生命周期/侦听器错误，记录并通知外部（用于展示）；
 * 2. `window.onerror` / `unhandledrejection`：捕获应用外的异步错误（如事件回调里的 throw），
 *    同样记录，避免「控制台红字 + 界面卡死无提示」。
 *
 * 只记录与通知，**不自动重载**（自动 reload 会丢失用户输入，且可能陷入崩溃循环）。
 */
export type CrashSource = 'render' | 'window' | 'unhandledrejection';

export interface CrashReport {
  source: CrashSource;
  message: string;
  /** 原始错误对象（便于日志/上报；展示层只用 message）。 */
  error: unknown;
}

/** 事件监听面（便于注入假 target 单测；与 before-unload.ts 同风格）。 */
export interface CrashEventTarget {
  addEventListener: (type: string, listener: (event: never) => void) => void;
  removeEventListener: (type: string, listener: (event: never) => void) => void;
}

export interface InstallCrashHandlerOptions {
  /** 记录（默认 console.error；测试注入收集器）。 */
  record?: (report: CrashReport) => void;
  /** 通知 UI（展示崩溃横幅的钩子，可失败）。 */
  notify?: (report: CrashReport) => void;
  /**
   * 事件监听目标。缺省 = 优先 window、其次 globalThis（真实浏览器 window === globalThis；
   * 但测试宿主下可能是两个 EventTarget）。注入后完全不触碰全局——单测首选。
   */
  target?: CrashEventTarget;
}

/** 把任意抛出值转成可读文案（Error → message；其它 → String）。 */
export function crashMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message === '' ? error.name : `${error.name}: ${error.message}`;
  }
  const text = String(error);
  return text === '' ? 'unknown error' : text;
}

/**
 * 安装全局错误处理器。
 * @returns 卸载函数（移除 window 监听；测试收尾用）。
 */
/** 任意错误处理器形状（Vue 的 ErrorHandler 是三参数，用 never[] 收口才可赋值）。 */
type AnyErrorHandler = (...args: never[]) => void;

/** 只依赖 `config.errorHandler` 这一项（结构化类型，便于脱离真实 Vue app 单测）。 */
export interface CrashHandlerHost {
  config: { errorHandler?: AnyErrorHandler | null };
}

/** 自动选取事件监听目标（window 优先，其次 globalThis；都没有则空实现，绝不抛错）。 */
export function detectTarget(): CrashEventTarget {
  const candidates = [
    (globalThis as { window?: unknown }).window,
    (globalThis as { document?: unknown }).document,
    globalThis,
  ];
  for (const candidate of candidates) {
    const asTarget = candidate as Partial<CrashEventTarget> | undefined;
    if (asTarget !== undefined && typeof asTarget.addEventListener === 'function') {
      return asTarget as CrashEventTarget;
    }
  }
  const noop: CrashEventTarget = { addEventListener: () => {}, removeEventListener: () => {} };
  return noop;
}

export function installCrashHandlers(
  app: CrashHandlerHost,
  options: InstallCrashHandlerOptions = {},
): () => void {
  const record =
    options.record ??
    ((report: CrashReport) => {
      // 应用级错误是运维/开发信号，保留在 console（web 不在 console:check 棘轮范围）。
      console.error(`[umm-web] ${report.source}: ${report.message}`, report.error);
    });
  const notify = options.notify;

  function report(source: CrashSource, error: unknown): void {
    const payload: CrashReport = { source, message: crashMessage(error), error };
    try {
      record(payload);
    } catch {
      /* 记录失败不能再抛（否则错误处理器自身崩溃） */
    }
    try {
      notify?.(payload);
    } catch {
      /* 展示失败同样不能递归 */
    }
  }

  app.config.errorHandler = (error) => report('render', error);

  const onWindowError = (event: ErrorEvent): void => {
    report('window', event.error ?? event.message);
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    report('unhandledrejection', event.reason);
  };

  const target = options.target ?? detectTarget();
  target.addEventListener('error', onWindowError as (event: never) => void);
  target.addEventListener('unhandledrejection', onRejection as (event: never) => void);

  return () => {
    target.removeEventListener('error', onWindowError as (event: never) => void);
    target.removeEventListener('unhandledrejection', onRejection as (event: never) => void);
  };
}
