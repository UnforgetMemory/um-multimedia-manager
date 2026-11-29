import { test, expect } from '@playwright/test';
import { attachBeforeUnload, onBeforeUnload } from '@umm/web/before-unload';

/**
 * 浏览器级离开守卫（`apps/web/src/before-unload.ts`）。
 *
 * 只测纯函数面：handler 的默认行为、attach/detach 配对、detach 幂等。
 * 真实链路（编辑态刷新被拦、放弃后解除、组件卸载不残留）由 web-movies e2e 覆盖。
 */
function fakeTarget() {
  const listeners = new Set<(event: BeforeUnloadEvent) => void>();
  return {
    listeners,
    addEventListener: (type: string, listener: (event: BeforeUnloadEvent) => void) => {
      if (type === 'beforeunload') listeners.add(listener);
    },
    removeEventListener: (type: string, listener: (event: BeforeUnloadEvent) => void) => {
      if (type === 'beforeunload') listeners.delete(listener);
    },
  };
}

function fakeEvent(): BeforeUnloadEvent {
  const event = {
    defaultPrevented: false,
    returnValue: '',
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  return event as unknown as BeforeUnloadEvent;
}

test.describe('beforeunload 守卫', () => {
  test('handler 同时 preventDefault 并设置 returnValue（兼容旧浏览器）', () => {
    const event = fakeEvent();
    onBeforeUnload(event);
    expect(event.defaultPrevented).toBe(true);
    expect(event.returnValue).toBe('');
  });

  test('attach 挂上、detach 摘除（无残留）', () => {
    const target = fakeTarget();
    const detach = attachBeforeUnload(target);
    expect(target.listeners.size).toBe(1);
    detach();
    expect(target.listeners.size).toBe(0);
  });

  test('detach 幂等：重复调用不抛错、不误删其他监听', () => {
    const target = fakeTarget();
    const other = () => {};
    target.addEventListener('beforeunload', other);
    const detach = attachBeforeUnload(target);
    expect(target.listeners.size).toBe(2);
    detach();
    detach();
    detach();
    expect(target.listeners.size).toBe(1);
    expect(target.listeners.has(other)).toBe(true);
  });

  test('没有 window 时返回空操作函数（SSR/测试环境安全）', () => {
    expect(() => attachBeforeUnload(undefined)()).not.toThrow();
  });
});
