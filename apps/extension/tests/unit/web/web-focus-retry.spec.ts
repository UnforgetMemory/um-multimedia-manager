import { expect, test } from '@playwright/test';
import { createFocusRetry } from '@umm/web-ui/composables/focus-retry';

/**
 * 浮层初始焦点重试的取消语义。
 *
 * 真实缺陷：面板由 `v-if` 渲染，activate 时节点可能还不存在 → 需要按帧重试聚焦。
 * 但关闭时**没有取消在途重试**：Esc 关闭后若元素仍在过渡期 DOM 里，重试会再次
 * `focus()` 它，把焦点从用户刚点的地方拽回正在关闭的对话框。
 */
interface FakeClock {
  advance: (ms: number) => void;
  pendingTimers: () => number;
  setTimeout: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (timer: ReturnType<typeof setTimeout>) => void;
}

function fakeClock(): FakeClock {
  let current = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; handler: () => void }>();
  return {
    advance(ms: number): void {
      const target = current + ms;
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

function setup(options: { active?: boolean; panelAfterAttempts?: number } = {}) {
  const clock = fakeClock();
  let active = options.active ?? true;
  let panelReady = options.panelAfterAttempts === 0;
  let attemptsNeeded = options.panelAfterAttempts ?? 0;
  const focused: string[] = [];
  const el = { focus: () => focused.push('panel') } as unknown as HTMLElement;

  const retry = createFocusRetry({
    panel: () => {
      if (panelReady) return el;
      if (attemptsNeeded > 0) {
        attemptsNeeded -= 1;
        if (attemptsNeeded === 0) panelReady = true;
      }
      return null;
    },
    stillActive: () => active,
    focus: (target) => (target as unknown as { focus: () => void }).focus(),
    intervalMs: 16,
    schedule: clock.setTimeout,
    cancelSchedule: clock.clearTimeout,
  });

  return {
    retry,
    clock,
    focused,
    deactivate: () => {
      active = false;
    },
    activate: () => {
      active = true;
    },
  };
}

test.describe('createFocusRetry', () => {
  test('面板已挂载：立即聚焦，不排定时器', () => {
    const { retry, clock, focused } = setup({ panelAfterAttempts: 0 });
    retry.start();
    expect(focused).toEqual(['panel']);
    expect(retry.pending).toBe(false);
    expect(clock.pendingTimers()).toBe(0);
  });

  test('面板延迟挂载：按帧重试直到聚焦成功', () => {
    const { retry, clock, focused } = setup({ panelAfterAttempts: 3 });
    retry.start();
    expect(focused, '首帧未挂载').toEqual([]);
    expect(retry.pending).toBe(true);
    clock.advance(16 * 3);
    expect(focused, '第 3 帧后聚焦').toEqual(['panel']);
    expect(retry.pending).toBe(false);
    expect(clock.pendingTimers()).toBe(0);
  });

  test('超过最大重试次数后停止（不无限跑）', () => {
    const { retry, clock, focused } = setup({ panelAfterAttempts: 99 });
    retry.start();
    clock.advance(16 * 20); // 远超 5 次
    expect(focused).toEqual([]);
    expect(retry.pending).toBe(false);
    expect(clock.pendingTimers(), '定时器全部释放').toBe(0);
    expect(retry.attempts()).toBeLessThanOrEqual(5);
  });

  test('cancel 后在途重试绝不再聚焦（Esc 关闭的关键护栏）', () => {
    const { retry, clock, focused, deactivate } = setup({ panelAfterAttempts: 3 });
    retry.start();
    expect(retry.pending).toBe(true);
    // 模拟关闭：先失活再 cancel（真实顺序：deactivate 内 activated=false + cancel）
    deactivate();
    retry.cancel();
    expect(retry.pending).toBe(false);
    expect(clock.pendingTimers()).toBe(0);
    clock.advance(1000);
    expect(focused, '关闭后不得抢焦点').toEqual([]);
  });

  test('失活但未 cancel 时：重试仍会自我终止（第二道护栏）', () => {
    const { retry, clock, focused, deactivate } = setup({ panelAfterAttempts: 3 });
    retry.start();
    deactivate(); // 只失活，不 cancel
    clock.advance(500);
    expect(focused, 'stillActive 为 false 时不得聚焦').toEqual([]);
    expect(clock.pendingTimers()).toBe(0);
  });

  test('start 幂等：重置计数，不会并行两套重试', () => {
    const { retry, clock, focused } = setup({ panelAfterAttempts: 2 });
    retry.start();
    retry.start(); // 重入
    expect(clock.pendingTimers(), '只有一个在途定时器').toBe(1);
    clock.advance(16 * 2);
    expect(focused).toEqual(['panel']);
  });
});
