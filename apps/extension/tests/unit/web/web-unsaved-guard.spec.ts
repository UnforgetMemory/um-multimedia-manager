import { test, expect } from '@playwright/test';
import { defineGlobal } from '../helpers/global-sandbox';
import { JSDOM } from 'jsdom';

/**
 * use-unsaved-guard — 详情编辑抽屉与创建对话框共享的「未保存修改」守卫。
 * 钉住四件事：
 * 1. 脏 → 挂 beforeunload、markClean/回退到干净态 → 摘除（不残留原生离开确认）；
 * 2. 组件卸载时无论脏不脏都摘除；
 * 3. isArmed=false（查看态/对话框关闭）永不判脏、也不挂守卫；
 * 4. 基线语义：改动后又改回 = 干净；markClean 把当前表单登记为新基线；
 *    动态 baseline() 变更也参与比较（布局上下文字段场景）。
 * 守卫按 JSON 快照比较、通过 globalThis.window 挂事件，所以这里用 jsdom 真事件验证。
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

type UnsavedGuard = import('@umm/web/movies/use-unsaved-guard').UnsavedGuard;

interface GuardForm {
  title: string;
  comment: string;
}

interface Harness {
  form: GuardForm;
  armed: { value: boolean };
  guard: () => UnsavedGuard;
  unmount: () => void;
}

interface MountOptions {
  armed?: boolean;
  /** 提供时走动态基线分支（否则用 markClean 快照）。 */
  baseline?: () => GuardForm;
}

const mounted: Harness[] = [];

async function mountGuard(options: MountOptions = {}): Promise<Harness> {
  const { createApp, h, reactive, ref } = await import('vue');
  const { useUnsavedGuard } = await import('@umm/web/movies/use-unsaved-guard');
  const form = reactive<GuardForm>({ title: '', comment: '' });
  const armed = ref(options.armed ?? true);
  let guard: UnsavedGuard | undefined;
  const app = createApp({
    setup() {
      guard = useUnsavedGuard({
        form,
        isArmed: () => armed.value,
        ...(options.baseline ? { baseline: options.baseline } : {}),
      });
      return () => h('div');
    },
  });
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  app.mount(container);
  let unmounted = false;
  const harness: Harness = {
    form,
    armed,
    guard: () => {
      if (!guard) throw new Error('useUnsavedGuard was not installed by the test component');
      return guard;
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

async function flush(): Promise<void> {
  const { nextTick } = await import('vue');
  await nextTick();
}

/** 以真实 beforeunload 事件探测守卫是否仍在挂：被拦截 = defaultPrevented。 */
function beforeUnloadWouldBlock(): boolean {
  const event = new dom.window.Event('beforeunload', { cancelable: true });
  dom.window.dispatchEvent(event);
  return event.defaultPrevented;
}

test.afterEach(() => {
  for (const harness of mounted.splice(0)) harness.unmount();
  dom.window.document.body.innerHTML = '';
});

test.describe('useUnsavedGuard', () => {
  test('dirty attaches beforeunload; markClean detaches it', async () => {
    const h = await mountGuard();
    try {
      expect(h.guard().isDirty.value).toBe(false);
      expect(beforeUnloadWouldBlock()).toBe(false);

      h.form.title = 'draft';
      await flush();
      expect(h.guard().isDirty.value).toBe(true);
      expect(beforeUnloadWouldBlock()).toBe(true);

      h.guard().markClean();
      await flush();
      expect(h.guard().isDirty.value).toBe(false);
      expect(beforeUnloadWouldBlock()).toBe(false);
    } finally {
      h.unmount();
    }
  });

  test('unmount detaches the guard even while dirty', async () => {
    const h = await mountGuard();
    h.form.comment = 'unsaved';
    await flush();
    expect(beforeUnloadWouldBlock()).toBe(true);
    h.unmount();
    expect(beforeUnloadWouldBlock()).toBe(false);
  });

  test('isArmed=false never reports dirty and never attaches', async () => {
    const h = await mountGuard({ armed: false });
    try {
      h.form.title = 'typed while disarmed';
      await flush();
      expect(h.guard().isDirty.value).toBe(false);
      expect(beforeUnloadWouldBlock()).toBe(false);

      h.armed.value = true;
      await flush();
      expect(h.guard().isDirty.value).toBe(true);
      expect(beforeUnloadWouldBlock()).toBe(true);
    } finally {
      h.unmount();
    }
  });

  test('changed-then-reverted form is clean again', async () => {
    const h = await mountGuard();
    try {
      h.form.title = 'draft';
      await flush();
      expect(beforeUnloadWouldBlock()).toBe(true);

      h.form.title = '';
      await flush();
      expect(h.guard().isDirty.value).toBe(false);
      expect(beforeUnloadWouldBlock()).toBe(false);
    } finally {
      h.unmount();
    }
  });

  test('markClean re-baselines the current form: later edits are dirty again', async () => {
    const h = await mountGuard();
    try {
      h.form.title = 'loaded from entry';
      h.form.comment = 'loaded comment';
      h.guard().markClean();
      await flush();
      expect(h.guard().isDirty.value).toBe(false);
      expect(beforeUnloadWouldBlock()).toBe(false);

      h.form.comment = 'edited';
      await flush();
      expect(h.guard().isDirty.value).toBe(true);
      expect(beforeUnloadWouldBlock()).toBe(true);
    } finally {
      h.unmount();
    }
  });

  test('dynamic baseline() participates in the comparison', async () => {
    const { reactive } = await import('vue');
    const base = reactive<GuardForm>({ title: 'layout-context', comment: '' });
    const h = await mountGuard({ baseline: () => base });
    try {
      h.form.title = 'layout-context';
      await flush();
      expect(h.guard().isDirty.value).toBe(false); // 与基线一致：只是布局上下文

      h.form.title = 'user input';
      await flush();
      expect(h.guard().isDirty.value).toBe(true);
      expect(beforeUnloadWouldBlock()).toBe(true);

      base.title = 'user input'; // 基线跟着更新后重新干净
      await flush();
      expect(h.guard().isDirty.value).toBe(false); // form 与基线都是 'user input' = 干净
      expect(beforeUnloadWouldBlock()).toBe(false);
    } finally {
      h.unmount();
    }
  });
});
