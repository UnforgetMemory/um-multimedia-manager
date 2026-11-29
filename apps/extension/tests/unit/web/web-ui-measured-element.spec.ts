import { test, expect } from '@playwright/test';
import { defineGlobal, initFileSandbox } from '../helpers/global-sandbox';
import { JSDOM } from 'jsdom';

/**
 * `useMeasuredElement`（packages/web-ui/src/composables/use-measured-element.ts）
 * 把 Tabs / SegmentedControl / Table 的测量脚手架收口后，行为必须与旧实现等价：
 * 1. 挂载立即测一次；有目标元素时建 ResizeObserver；
 * 2. ResizeObserver 回调再次测量；
 * 3. `windowResize: true` 时监听 window resize（Table 的滚动几何），卸载后不再响应；
 * 4. `watchSources` 变化 → nextTick 后重测；
 * 5. `afterFonts`（默认 true）在字体就绪后再测一次，`false` 时不做；
 * 6. 卸载时 disconnect（漏掉会让 `ui-cleanup.mjs` 的监听器泄漏守卫变红）。
 *
 * Vue runtime-dom 在模块初始化时捕获 `document`，所以 Vue 与目标模块都延迟 import
 * （仓库同款：use-locale-sync.spec）。
 */

initFileSandbox();

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' });
defineGlobal('window', dom.window);
defineGlobal('document', dom.window.document);
defineGlobal('navigator', dom.window.navigator);
defineGlobal('Node', dom.window.Node);
defineGlobal('Element', dom.window.Element);
defineGlobal('HTMLElement', dom.window.HTMLElement);

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observed: Element[] = [];
  disconnected = false;
  private readonly callback: () => void;

  constructor(callback: () => void) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(element: Element): void {
    this.observed.push(element);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  trigger(): void {
    this.callback();
  }
}

defineGlobal('ResizeObserver', FakeResizeObserver);

interface MountOptions {
  sources?: boolean;
  windowResize?: boolean;
  afterFonts?: boolean;
  target?: (element: HTMLElement) => HTMLElement | null;
}

async function mountMeasured(options: MountOptions = {}) {
  const vue = await import('vue');
  const mod = await import('@umm/web-ui/composables/use-measured-element');
  let calls = 0;
  const element = dom.window.document.createElement('div');
  const source = vue.ref(0);
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const app = vue.createApp({
    setup() {
      mod.useMeasuredElement(
        () => (options.target ? options.target(element) : element),
        () => {
          calls += 1;
        },
        {
          watchSources: options.sources === false ? undefined : () => source.value,
          windowResize: options.windowResize,
          afterFonts: options.afterFonts,
        },
      );
      return () => vue.h('div');
    },
  });
  app.mount(container);
  await vue.nextTick();
  return {
    vue,
    element,
    source,
    calls: () => calls,
    unmount: () => {
      app.unmount();
      container.remove();
    },
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test.afterEach(() => {
  FakeResizeObserver.instances = [];
  dom.window.document.body.innerHTML = '';
  delete (dom.window.document as { fonts?: unknown }).fonts;
});

test.describe('useMeasuredElement', () => {
  test('挂载即测一次并 observe 目标；卸载 disconnect', async () => {
    const h = await mountMeasured({ sources: false });
    expect(h.calls()).toBe(1);
    expect(FakeResizeObserver.instances).toHaveLength(1);
    expect(FakeResizeObserver.instances[0]?.observed).toEqual([h.element]);
    h.unmount();
    expect(FakeResizeObserver.instances[0]?.disconnected).toBe(true);
  });

  test('ResizeObserver 回调再次测量', async () => {
    const h = await mountMeasured({ sources: false });
    FakeResizeObserver.instances[0]?.trigger();
    expect(h.calls()).toBe(2);
    h.unmount();
  });

  test('windowResize：监听 window resize；默认不监听；卸载后移除', async () => {
    const withResize = await mountMeasured({ sources: false, windowResize: true });
    withResize.unmount();
    const afterUnmount = withResize.calls();

    const h = await mountMeasured({ sources: false, windowResize: true });
    const before = h.calls();
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    expect(h.calls()).toBe(before + 1);
    h.unmount();
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    expect(h.calls(), '卸载后不得再响应 resize').toBe(before + 1);
    expect(afterUnmount).toBe(1);

    const plain = await mountMeasured({ sources: false });
    const plainBefore = plain.calls();
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    expect(plain.calls(), '默认不监听 window resize').toBe(plainBefore);
    plain.unmount();
  });

  test('watchSources 变化 → nextTick 重测', async () => {
    const h = await mountMeasured();
    expect(h.calls()).toBe(1);
    h.source.value = 1;
    await h.vue.nextTick();
    await h.vue.nextTick();
    expect(h.calls()).toBe(2);
    h.unmount();
  });

  test('afterFonts 默认在字体就绪后再测；false 时不做', async () => {
    Object.defineProperty(dom.window.document, 'fonts', {
      value: { ready: Promise.resolve() },
      configurable: true,
    });
    const withFonts = await mountMeasured({ sources: false });
    await flushMicrotasks();
    expect(withFonts.calls(), '字体就绪后 +1 次').toBe(2);
    withFonts.unmount();

    FakeResizeObserver.instances = [];
    const withoutFonts = await mountMeasured({ sources: false, afterFonts: false });
    await flushMicrotasks();
    expect(withoutFonts.calls(), 'afterFonts:false 不额外测量').toBe(1);
    withoutFonts.unmount();
  });

  test('目标元素为 null：不抛错、不建 observer', async () => {
    const h = await mountMeasured({ sources: false, target: () => null });
    expect(h.calls()).toBe(1);
    expect(FakeResizeObserver.instances).toHaveLength(0);
    h.unmount();
  });
});
