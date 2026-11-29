import { expect, test } from '@playwright/test';
import { createDebounced } from '@umm/web/movies/debounce';

/**
 * 搜索防抖的卸载清理。
 *
 * 真实缺陷：MoviesView 内联防抖只在「下一次输入」时 clearTimeout，`App.vue` 用
 * `v-if/v-else` 切视图会真正卸载组件 → 输入后立刻切 tab，250ms 后定时器仍触发
 * `loadEntries()`，对已卸载组件发请求。
 */
interface FakeClock {
  now: () => number;
  advance: (ms: number) => void;
  pendingTimers: () => number;
}

function fakeClock(): FakeClock & {
  setTimeout: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (timer: ReturnType<typeof setTimeout>) => void;
} {
  let current = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; handler: () => void }>();

  return {
    now: () => current,
    advance(ms: number): void {
      const target = current + ms;
      // 按到期时间顺序执行（真实定时器语义）
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        const [id, timer] = due;
        timers.delete(id);
        current = timer.at;
        timer.handler();
      }
      current = target;
    },
    pendingTimers: () => timers.size,
    setTimeout(handler: () => void, ms: number): ReturnType<typeof setTimeout> {
      const id = nextId++;
      timers.set(id, { at: current + ms, handler });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout(timer: ReturnType<typeof setTimeout>): void {
      timers.delete(timer as unknown as number);
    },
  };
}

test.describe('createDebounced', () => {
  test('窗口内多次调用只执行最后一次', () => {
    const clock = fakeClock();
    const seen: string[] = [];
    const debounced = createDebounced<string>((value) => seen.push(value), 250, clock);

    debounced('a');
    clock.advance(100);
    debounced('ab');
    clock.advance(100);
    debounced('abc');
    expect(seen, '尚未到窗口').toEqual([]);
    clock.advance(250);
    expect(seen, '只执行最后一次').toEqual(['abc']);
  });

  test('cancel 后不再执行（卸载清理的关键语义）', () => {
    const clock = fakeClock();
    const seen: string[] = [];
    const debounced = createDebounced<string>((value) => seen.push(value), 250, clock);

    debounced('星际');
    expect(debounced.pending, '有待执行').toBe(true);
    debounced.cancel();
    expect(debounced.pending).toBe(false);
    clock.advance(1000);
    expect(seen, '取消后绝不执行').toEqual([]);
    expect(clock.pendingTimers(), '定时器已释放').toBe(0);
  });

  test('cancel 幂等；取消后可再次使用', () => {
    const clock = fakeClock();
    const seen: string[] = [];
    const debounced = createDebounced<string>((value) => seen.push(value), 250, clock);

    debounced.cancel(); // 从未调度过
    expect(debounced.pending).toBe(false);

    debounced('第一次');
    debounced.cancel();
    debounced.cancel(); // 重复取消不抛
    clock.advance(500);
    expect(seen).toEqual([]);

    debounced('第二次');
    clock.advance(250);
    expect(seen, '取消后仍可正常调度').toEqual(['第二次']);
  });

  test('执行后 pending 归零（不会残留定时器）', () => {
    const clock = fakeClock();
    const debounced = createDebounced<number>(() => {}, 250, clock);
    debounced(1);
    expect(debounced.pending).toBe(true);
    clock.advance(250);
    expect(debounced.pending).toBe(false);
    expect(clock.pendingTimers()).toBe(0);
  });

  test('默认参数用全局定时器也能工作（集成面冒烟）', async () => {
    const seen: string[] = [];
    const debounced = createDebounced<string>((value) => seen.push(value), 10);
    debounced('x');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(seen).toEqual(['x']);
    expect(debounced.pending).toBe(false);
  });
});
