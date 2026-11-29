/**
 * 搜索输入防抖（带卸载清理）。
 *
 * 缺陷背景：MoviesView 里内联的 debounce 只在**下一次输入**时 `clearTimeout`，
 * 组件卸载时没有清理。而 `App.vue` 用 `v-if/v-else` 切视图 → 切到「记录镜像」
 * 会**真的卸载** MoviesView。于是：输入关键词后立刻切 tab，250ms 后定时器照样
 * 触发 `loadEntries()`——对一个已卸载组件发请求，白耗一次网络与解析，
 * 且若期间用户切回来会看到「意外的」结果刷新。
 *
 * 这里把定时器生命周期交给调用方显式释放（`cancel()` + `onBeforeUnmount`）。
 */

type Timer = ReturnType<typeof setTimeout>;

export interface DebouncedCallback<T> {
  /** 记录一次调用；窗口内多次调用只执行最后一次。 */
  (value: T): void;
  /** 取消待执行的回调（卸载时必须调用）。 */
  cancel: () => void;
  /** 是否有待执行的回调（测试/诊断用）。 */
  readonly pending: boolean;
}

/**
 * @param run 真正执行的回调
 * @param delayMs 防抖窗口
 * @param schedule 定时器实现（测试可注入假时钟）
 */
export function createDebounced<T>(
  run: (value: T) => void,
  delayMs: number,
  schedule: {
    setTimeout: (handler: () => void, ms: number) => Timer;
    clearTimeout: (timer: Timer) => void;
  } = {
    setTimeout: (handler, ms) => setTimeout(handler, ms),
    clearTimeout: (timer) => clearTimeout(timer),
  },
): DebouncedCallback<T> {
  let timer: Timer | undefined;

  const debounced = ((value: T): void => {
    if (timer !== undefined) schedule.clearTimeout(timer);
    timer = schedule.setTimeout(() => {
      timer = undefined;
      run(value);
    }, delayMs);
  }) as DebouncedCallback<T>;

  debounced.cancel = (): void => {
    if (timer === undefined) return;
    schedule.clearTimeout(timer);
    timer = undefined;
  };

  Object.defineProperty(debounced, 'pending', {
    get: () => timer !== undefined,
  });

  return debounced;
}
