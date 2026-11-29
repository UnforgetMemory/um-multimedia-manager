import { test, expect } from '@playwright/test';
import { createApp, defineComponent, h, nextTick, ref, Teleport, type Ref } from 'vue';
import { useOverlay } from '@umm/web-ui/composables/use-overlay';

/**
 * @umm/web-ui useOverlay 的**叠加语义**（多浮层）：
 *  - 只有栈顶浮层响应 Escape（下层不抢键盘）；
 *  - 背景滚动锁按引用计数：第一个打开时锁、最后一个关闭时还原；
 *  - 应用根 `#app` 在模态打开期间 inert，关闭后撤掉；
 *  - 焦点按各浮层自己的 previousFocus 归还。
 *
 * 用最小 Vue 应用 + Teleport 到 body 复刻真实 Dialog/Drawer 的形态（面板必须在 #app 之外，
 * 否则 inert 会连面板一起禁掉）。此前这套语义只有临时探针覆盖，这里钉进单测。
 */

type BoolRef = Ref<boolean>;

interface Harness {
  openA: BoolRef;
  openB: BoolRef;
  events: string[];
  unmount: () => void;
  cleanup: () => void;
}

function createOverlayComponent(name: 'A' | 'B', open: BoolRef, events: string[]) {
  return defineComponent({
    name: `Overlay${name}`,
    setup() {
      const panel = ref<HTMLElement | null>(null);
      useOverlay(
        open,
        () => {
          events.push(`${name}:close`);
          open.value = false;
        },
        panel,
      );
      return () =>
        h(Teleport, { to: 'body' }, [
          h('div', { 'data-panel': name, ref: panel, tabindex: -1 }, [
            h('button', { 'data-btn': name }, `panel ${name}`),
          ]),
        ]);
    },
  });
}

function mountOverlayHarness(): Harness {
  const appRoot = document.createElement('div');
  appRoot.id = 'app';
  document.body.appendChild(appRoot);

  const openA: BoolRef = ref(false);
  const openB: BoolRef = ref(false);
  const events: string[] = [];
  const OverlayA = createOverlayComponent('A', openA, events);
  const OverlayB = createOverlayComponent('B', openB, events);

  const app = createApp({
    setup() {
      return () =>
        h('div', [
          h('button', { 'data-trigger': 'A', onClick: () => (openA.value = true) }, 'open A'),
          h('button', { 'data-trigger': 'B', onClick: () => (openB.value = true) }, 'open B'),
          h(OverlayA),
          h(OverlayB),
        ]);
    },
  });
  app.mount(appRoot);

  const bodyOverflowBefore = document.body.style.overflow;
  return {
    openA,
    openB,
    events,
    unmount: () => app.unmount(),
    cleanup: () => {
      app.unmount();
      appRoot.remove();
      document.querySelectorAll('[data-panel]').forEach((el) => el.remove());
      document.body.style.overflow = bodyOverflowBefore;
    },
  };
}

/** 该运行环境没有 KeyboardEvent 构造器（见 web-ui-overlay.spec.ts 同类注释）：用最小事件桩。 */
function esc(): void {
  // 必须用 document 自己 realm 的事件对象（jsdom 的 dispatchEvent 会校验原型链）
  const event = document.createEvent('Event') as Event & { key?: string };
  event.initEvent('keydown', true, true);
  Object.defineProperty(event, 'key', { value: 'Escape' });
  document.dispatchEvent(event);
}
const appRoot = () => document.getElementById('app');
const appInert = () => appRoot()?.hasAttribute('inert') ?? null;

test.describe('@umm/web-ui useOverlay 叠加语义', () => {
  test('首个浮层：锁滚动 + 背景 inert；关闭后全部还原', async () => {
    const harness = mountOverlayHarness();
    try {
      expect(appInert(), '初始不应 inert').toBe(false);
      harness.openA.value = true;
      await nextTick();
      expect(document.body.style.overflow, '锁滚动').toBe('hidden');
      expect(appInert(), '打开后背景 inert').toBe(true);

      harness.openA.value = false;
      await nextTick();
      expect(document.body.style.overflow, '关闭后还原滚动').toBe('');
      expect(appInert(), '关闭后撤 inert').toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test('嵌套浮层：Escape 只关栈顶；滚动锁与 inert 到最后一个关闭才释放', async () => {
    const harness = mountOverlayHarness();
    try {
      harness.openA.value = true;
      await nextTick();
      harness.openB.value = true;
      await nextTick();
      expect(document.body.style.overflow).toBe('hidden');
      expect(appInert()).toBe(true);

      esc();
      await nextTick();
      expect(harness.events, 'Escape 只关栈顶 B').toEqual(['B:close']);
      expect(harness.openA.value, 'A 仍开着').toBe(true);
      expect(document.body.style.overflow, '还剩一层 ⇒ 继续锁').toBe('hidden');
      expect(appInert(), '还剩一层 ⇒ 继续 inert').toBe(true);

      esc();
      await nextTick();
      expect(harness.events, '第二次 Escape 才关 A').toEqual(['B:close', 'A:close']);
      expect(harness.openA.value).toBe(false);
      expect(document.body.style.overflow, '全部关闭后还原').toBe('');
      expect(appInert(), '全部关闭后撤 inert').toBe(false);
    } finally {
      harness.cleanup();
    }
  });
});
/*
 * 为什么这里不测「焦点归还」：jsdom 里面板由 v-if 渲染、焦点又依赖调度，
 * 在整套单测并行时会抖。该行为已由 web e2e（Dialog Esc 关闭后焦点回到触发元素、
 * 记录详情关闭后回到行）与 .um.agents/tmp/verify-inert.mjs 的实测覆盖。
 */
