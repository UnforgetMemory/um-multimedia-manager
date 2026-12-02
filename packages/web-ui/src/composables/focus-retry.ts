/**
 * 浮层「初始焦点重试」的定时器管理（从 use-overlay 抽出，便于单测钉住取消语义）。
 *
 * 背景：面板由 `v-if="open"` 渲染，activate 的那一刻节点可能还不存在 ⇒ 需要按帧重试
 * 聚焦（最多 5 次，约 80ms）。但**关闭时没有取消在途的重试**：
 * - 用户开着浮层、重试仍在跑时按 Esc 关闭 → 若面板元素在过渡期仍留在 DOM，
 *   重试会再次 `focus()` 它，把焦点从用户刚点的地方**抢回正在关闭的对话框**；
 * - 组件卸载后重试仍会跑满 5 次（无害但白耗）。
 *
 * 因此把「调度 + 取消」收敛到这里：`cancel()` 必须在 deactivate/卸载时调用，
 * 且每次重试前重新确认「仍然处于激活态」。
 */

type Timer = ReturnType<typeof setTimeout>;

export interface FocusRetryOptions {
  /** 取当前面板元素（未挂载时返回 null）。 */
  panel: () => HTMLElement | null;
  /** 是否仍应继续重试（浮层仍打开 / 组件仍挂载）。 */
  stillActive: () => boolean;
  /**
   * 本轮是否**需要**落焦点（默认为「总是需要」）。
   *
   * 用于「焦点兜底」场景：目标不是「把焦点放到面板」，而是「焦点丢失时把它捞回面板」。
   * 返回 false 时**本轮不动作但继续等待**——焦点可能在这一帧之后才丢（删除行触发的
   * 重渲染把焦点节点移除，就是我方要兜的那一类）；窗口内一旦真丢了就立刻捞回。
   * 也就是说 false 既不抢焦点，也不提前终结窗口。
   */
  shouldFocus?: () => boolean;
  /** 真正落焦点的动作（默认取首焦点策略）。 */
  focus: (el: HTMLElement) => void;
  /** 最大重试次数（默认 5，约 80ms）。 */
  maxAttempts?: number;
  /** 重试间隔毫秒（默认 16，约一帧）。 */
  intervalMs?: number;
  schedule?: (handler: () => void, ms: number) => Timer;
  cancelSchedule?: (timer: Timer) => void;
}

export interface FocusRetry {
  /** 开始（幂等：重复调用会重置计数）。 */
  start: () => void;
  /** 取消在途重试（关闭/卸载必须调用）。 */
  cancel: () => void;
  /** 是否有在途重试（测试/诊断用）。 */
  readonly pending: boolean;
  /** 已尝试次数（测试用）。 */
  readonly attempts: () => number;
}

export function createFocusRetry(options: FocusRetryOptions): FocusRetry {
  const maxAttempts = options.maxAttempts ?? 5;
  const intervalMs = options.intervalMs ?? 16;
  const schedule = options.schedule ?? ((handler, ms) => setTimeout(handler, ms));
  const cancelSchedule = options.cancelSchedule ?? ((timer) => clearTimeout(timer));

  let timer: Timer | undefined;
  let attempt = 0;

  function stop(): void {
    if (timer === undefined) return;
    cancelSchedule(timer);
    timer = undefined;
  }

  function run(): void {
    timer = undefined;
    // 关闭/卸载后绝不再抢焦点：这是「Esc 关闭后焦点被拽回」的直接护栏。
    if (!options.stillActive()) return;
    // 兜底场景：焦点仍然正常时本轮不动作（不抢用户刚点的位置），但**继续等**——
    // 焦点可能在后续帧才丢（渲染移除焦点节点）。窗口用尽仍正常就自然结束。
    const needed = options.shouldFocus === undefined || options.shouldFocus();
    if (needed) {
      const el = options.panel();
      if (el !== null) {
        options.focus(el);
        return;
      }
    }
    if (attempt >= maxAttempts) return;
    attempt += 1;
    timer = schedule(run, intervalMs);
  }

  const retry: FocusRetry = {
    start(): void {
      stop();
      attempt = 0;
      run();
    },
    cancel(): void {
      stop();
    },
    get pending(): boolean {
      return timer !== undefined;
    },
    attempts: () => attempt,
  };

  return retry;
}
