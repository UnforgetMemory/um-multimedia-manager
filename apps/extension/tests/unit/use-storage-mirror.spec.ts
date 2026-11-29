import { test, expect } from '@playwright/test';
import { defineGlobal } from './helpers/global-sandbox';
import { JSDOM } from 'jsdom';

/**
 * use-storage-mirror — 设置页跨 tab 镜像的共享实现。
 * 钉住四件事（原三份私有副本的核心语义）：
 * 1. 生命周期：start 装载完成后才挂监听、卸载时按**同一函数引用**摘除、start 只跑一次；
 * 2. 只认 local 存储区，且只对登记键的变更调用 apply；
 * 3. 重入窗口：apply 期间到达的回声（自身回写触发的 onChanged）被抑制、不重复应用；
 * 4. 窗口结束后下一次外部变更照常应用（抑制不是永久关闭）。
 * Vue 运行时在模块初始化时抓取 DOM 全局，所以 Vue 相关导入一律惰性。
 */

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' });
defineGlobal('window', dom.window);
defineGlobal('document', dom.window.document);
defineGlobal('navigator', dom.window.navigator);
defineGlobal('Node', dom.window.Node);
defineGlobal('Element', dom.window.Element);
defineGlobal('HTMLElement', dom.window.HTMLElement);
defineGlobal('SVGElement', dom.window.SVGElement);
defineGlobal('MathMLElement', dom.window.MathMLElement);

type StorageChangeHandler = (
  changes: Record<string, chrome.storage.StorageChange>,
  area: string,
) => void;

const added: StorageChangeHandler[] = [];
const removed: StorageChangeHandler[] = [];

defineGlobal('chrome', {
  storage: {
    onChanged: {
      addListener: (fn: StorageChangeHandler) => added.push(fn),
      removeListener: (fn: StorageChangeHandler) => removed.push(fn),
    },
  },
});

function change(newValue: unknown): chrome.storage.StorageChange {
  return { newValue } as chrome.storage.StorageChange;
}

/** 模拟 chrome 派发：已摘除的监听不再收到事件（与真实 API 一致）。 */
function fire(changes: Record<string, chrome.storage.StorageChange>, area = 'local'): void {
  for (const fn of added) {
    if (!removed.includes(fn)) fn(changes, area);
  }
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

type StorageMirror = import('@/feature/composables/use-storage-mirror').StorageMirror;
type MirrorOptions = import('@/feature/composables/use-storage-mirror').StorageMirrorOptions;

interface Harness {
  mirror: () => StorageMirror;
  unmount: () => void;
}

const mounted: Harness[] = [];

async function mountMirror(overrides: Partial<MirrorOptions> = {}): Promise<Harness> {
  const { createApp, h } = await import('vue');
  const { useStorageMirror } = await import('@/feature/composables/use-storage-mirror');
  let mirror: StorageMirror | undefined;
  const app = createApp({
    setup() {
      mirror = useStorageMirror({
        keys: overrides.keys ?? ['alpha'],
        apply: overrides.apply ?? (() => {}),
        ...(overrides.start ? { start: overrides.start } : {}),
      });
      return () => h('div');
    },
  });
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  app.mount(container);
  let unmounted = false;
  const harness: Harness = {
    mirror: () => {
      if (!mirror) throw new Error('useStorageMirror was not installed by the test component');
      return mirror;
    },
    unmount: () => {
      if (unmounted) return;
      unmounted = true;
      app.unmount();
      container.remove();
    },
  };
  mounted.push(harness);
  return harness;
}

test.afterEach(() => {
  for (const harness of mounted.splice(0)) harness.unmount();
  added.length = 0;
  removed.length = 0;
  dom.window.document.body.innerHTML = '';
});

test.describe('useStorageMirror', () => {
  test('start runs exactly once and the listener attaches only after it resolves', async () => {
    let starts = 0;
    let releaseStart: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const h = await mountMirror({
      start: () => {
        starts++;
        return gate;
      },
    });
    await flush();
    expect(starts).toBe(1);
    expect(added).toHaveLength(0); // 装载未完成就挂监听会把装载结果写成「外部变更」

    releaseStart?.();
    await flush();
    expect(added).toHaveLength(1);

    h.unmount();
    await flush();
    expect(starts).toBe(1); // 卸载不重跑装载
  });

  test('teardown removes the exact listener identity', async () => {
    const h = await mountMirror();
    await flush();
    expect(added).toHaveLength(1);
    h.unmount();
    expect(removed).toEqual([added[0]]); // 同一引用，不是新闭包
  });

  test('non-local storage areas are ignored', async () => {
    const applied: number[] = [];
    await mountMirror({ apply: () => applied.push(1) });
    await flush();
    fire({ alpha: change('x') }, 'sync');
    fire({ alpha: change('x') }, 'session');
    fire({ alpha: change('x') }, 'managed');
    await flush();
    expect(applied).toHaveLength(0);
  });

  test('only registered keys reach apply', async () => {
    const applied: string[] = [];
    await mountMirror({
      keys: ['alpha'],
      apply: (changes) => applied.push(Object.keys(changes).join(',')),
    });
    await flush();
    fire({ beta: change(1) });
    await flush();
    expect(applied).toHaveLength(0);
    fire({ alpha: change(2) });
    await flush();
    expect(applied).toEqual(['alpha']);
  });

  test('echo arriving inside the sync window is suppressed (apply is not re-entered)', async () => {
    const applied: string[] = [];
    const windowStates: boolean[] = [];
    let echoFired = false;
    let harness: Harness | undefined;
    harness = await mountMirror({
      apply: (changes) => {
        applied.push(Object.keys(changes).join(','));
        // 调用方 watcher 读的正是这个窗口
        windowStates.push(harness ? harness.mirror().syncing() : false);
        if (echoFired) return;
        echoFired = true;
        // 真实回声：apply 改完字段 → 自身 watcher 回写本地存储 → onChanged 再进来
        fire({ alpha: change('echo') });
      },
    });
    await flush();
    fire({ alpha: change('external') });
    await flush();

    expect(applied).toEqual(['alpha']); // 回声没有被当成第二次外部变更
    expect(windowStates).toEqual([true]);
    await flush();
    expect(harness.mirror().syncing()).toBe(false); // 窗口已关
  });

  test('after the window settles a fresh external change applies again', async () => {
    const applied: string[] = [];
    await mountMirror({
      apply: (changes) => applied.push(String(changes.alpha?.newValue)),
    });
    await flush();
    fire({ alpha: change('first') });
    await flush();
    fire({ alpha: change('second') });
    await flush();
    expect(applied).toEqual(['first', 'second']);
  });

  test('a change that arrives before start resolves is not applied, later ones are', async () => {
    const applied: string[] = [];
    let releaseStart: (() => void) | undefined;
    await mountMirror({
      apply: (changes) => applied.push(String(changes.alpha?.newValue)),
      start: () =>
        new Promise<void>((resolve) => {
          releaseStart = resolve;
        }),
    });
    await flush();
    fire({ alpha: change('too-early') }); // 监听还没挂上
    releaseStart?.();
    await flush();
    fire({ alpha: change('after-start') });
    await flush();
    expect(applied).toEqual(['after-start']);
  });
});
