import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

  test('shouldFocus=false：本轮不动作但继续等待（焦点可能随后才丢）', () => {
    const clock = fakeClock();
    let needFocus = false;
    const focused: string[] = [];
    const el = { focus: () => focused.push('panel') } as unknown as HTMLElement;
    const retry = createFocusRetry({
      panel: () => el,
      stillActive: () => true,
      shouldFocus: () => needFocus,
      focus: (target) => (target as unknown as { focus: () => void }).focus(),
      intervalMs: 16,
      maxAttempts: 5,
      schedule: clock.setTimeout,
      cancelSchedule: clock.clearTimeout,
    });

    retry.start();
    expect(focused, '焦点正常时不抢').toEqual([]);
    clock.advance(16 * 3);
    expect(focused, '三帧后焦点仍正常 ⇒ 依旧不动作').toEqual([]);
    expect(retry.pending, '窗口未用尽 ⇒ 仍在等（不是提前放弃）').toBe(true);

    // 焦点在窗口内丢失（渲染移除焦点节点）⇒ 立刻捞回
    needFocus = true;
    clock.advance(16);
    expect(focused, '丢失后下一帧落焦点').toEqual(['panel']);
    expect(clock.pendingTimers(), '动作后不再排定时器').toBe(0);
  });

  test('shouldFocus 始终 false：窗口用尽后自然结束（不无限轮询）', () => {
    const clock = fakeClock();
    const focused: string[] = [];
    const el = { focus: () => focused.push('panel') } as unknown as HTMLElement;
    const retry = createFocusRetry({
      panel: () => el,
      stillActive: () => true,
      shouldFocus: () => false,
      focus: (target) => (target as unknown as { focus: () => void }).focus(),
      intervalMs: 16,
      maxAttempts: 3,
      schedule: clock.setTimeout,
      cancelSchedule: clock.clearTimeout,
    });

    retry.start();
    clock.advance(16 * 10);
    expect(focused, '焦点始终正常 ⇒ 一次都不抢').toEqual([]);
    expect(clock.pendingTimers(), '定时器全部释放').toBe(0);
    expect(retry.attempts()).toBeLessThanOrEqual(3);
  });
});

/**
 * 兜底阈值 ↔ 应用过渡窗口的耦合（ADR-047 风险 1 的可执行化）。
 *
 * 背景：焦点兜底的起点必须**大于**应用自己复原焦点的耗时（`out-in` 过渡：离场 + 入场），
 * 否则兜底会抢在前面，应用看到「焦点已被处理」而主动让位，最终把用户按在面板上
 * （实测 3 帧红 / 15 帧红 / 25 帧绿）。此前这层关系只写在注释里——这里把两个文件放一起核对。
 */
test.describe('焦点兜底阈值与应用过渡窗口的耦合', () => {
  const REPO_ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
  const overlaySrc = readFileSync(
    path.join(REPO_ROOT, 'packages/web-ui/src/composables/use-overlay.ts'),
    'utf8',
  );
  const themeCss = readFileSync(path.join(REPO_ROOT, 'packages/web-ui/src/theme.css'), 'utf8');

  const pickNumber = (source: string, name: string): number => {
    const match = source.match(new RegExp(`${name}\\s*=\\s*(\\d+)`));
    expect(match, `${name} 必须是一个数字常量`).not.toBeNull();
    return Number(match?.[1]);
  };
  const pickDuration = (name: string): number => {
    const match = themeCss.match(new RegExp(`--ui-dur-${name}:\\s*(\\d+)ms`));
    expect(match, `theme.css 必须定义 --ui-dur-${name}（ms）`).not.toBeNull();
    return Number(match?.[1]);
  };

  test('兜底起点 > 2×离场/入场动效，且总窗口足够复查', () => {
    const frames = pickNumber(overlaySrc, 'FOCUS_FLOOR_FRAMES');
    const windowMs = pickNumber(overlaySrc, 'FOCUS_FLOOR_MS');
    const frameMs = 16; // fallbackFocusRetry 的 intervalMs（下方同文件断言）
    const fast = pickDuration('fast');

    const floorStartMs = frames * frameMs;
    const outInMs = fast * 2; // Transition mode="out-in"：离场 + 入场各一条 --ui-dur-fast

    expect(
      floorStartMs,
      `兜底起点 ${floorStartMs}ms 必须大于应用过渡窗口 ${outInMs}ms（否则会抢在应用复原焦点之前）`,
    ).toBeGreaterThan(outInMs);
    expect(
      windowMs,
      `总窗口 ${windowMs}ms 必须覆盖起点 ${floorStartMs}ms 之后仍有复查余量`,
    ).toBeGreaterThan(floorStartMs + outInMs);

    // 帧长假设必须与实现一致：改动 intervalMs 而不改 FOCUS_FLOOR_FRAMES 会让上面的换算失真
    expect(
      overlaySrc,
      'fallbackFocusRetry 的 intervalMs 必须是 16（本用例按 16ms/帧换算）',
    ).toMatch(/fallbackFocusRetry = createFocusRetry\(\{[\s\S]*?intervalMs: 16,/);
    expect(
      overlaySrc,
      'maxAttempts 必须从 FOCUS_FLOOR_MS 派生，不能留下 960–1600ms 的采样盲区',
    ).toMatch(/maxAttempts: Math\.ceil\(FOCUS_FLOOR_MS \/ 16\),/);
  });
});
