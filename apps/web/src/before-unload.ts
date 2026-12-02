/**
 * 浏览器级离开守卫（`beforeunload`）：脏状态下让浏览器弹原生确认，避免刷新/关标签页静默丢编辑。
 *
 * 抽成纯函数是为了可单测：传一个「像 Window 的最小对象」即可验证挂/摘与默认行为，
 * 不需要 jsdom 或真实浏览器（真实链路另有 e2e：web-movies 的 beforeunload 用例）。
 */

export interface BeforeUnloadTarget {
  addEventListener: (type: 'beforeunload', listener: (event: BeforeUnloadEvent) => void) => void;
  removeEventListener: (type: 'beforeunload', listener: (event: BeforeUnloadEvent) => void) => void;
}

/** 触发浏览器原生「确定离开？」：两个字段都要设（旧版浏览器只认 returnValue）。 */
export function onBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

/**
 * 挂上离开守卫，返回摘除函数（幂等）。
 * 调用方在「变脏」时 attach、「变干净/组件卸载」时调用返回的 detach。
 *
 * 「不是真 Window」的第 3 种情况也必须无害：单测/非 DOM 环境里 `globalThis.window` 可能是
 * 其它 spec 留下的**部分桩**（有 `window` 对象但没有 addEventListener）。2026-12-01 实测：
 * 全量套件里 worker 复用让前一个 spec 的 `window` 桩残留，这里直接 `TypeError` 打穿了
 * `useUnsavedGuard` 的 `watch(immediate)` —— 单跑复现不了。因此按能力检测，而不是只看真值。
 */
export function attachBeforeUnload(target: BeforeUnloadTarget | undefined): () => void {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  target.addEventListener('beforeunload', onBeforeUnload);
  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    if (typeof target.removeEventListener !== 'function') return;
    target.removeEventListener('beforeunload', onBeforeUnload);
  };
}
