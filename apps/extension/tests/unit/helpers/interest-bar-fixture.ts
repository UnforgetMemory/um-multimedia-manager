/**
 * jsdom fixture for UmmInterestBar unit specs.
 *
 * jsdom globals must exist before 'vue' is first imported (runtime-dom captures
 * document at module init), so this module only exposes setup; specs call
 * setupInterestBarDom() at module scope and load business modules dynamically.
 * Shared by interest-bar-hooks.spec.ts and interest-bar-segmented.spec.ts.
 */
import { defineGlobal } from './global-sandbox';
import { JSDOM } from 'jsdom';

/**
 * 建立 jsdom 全局。必须在 spec 模块作用域调用（global-sandbox 需要把
 * defineGlobal 归因到具体 spec 文件；放在 helper 顶层会失去归属）。
 * `initFileSandbox()` 由 spec 先调用。
 */
export function setupInterestBarDom(): void {
  dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://movie.douban.com/',
    pretendToBeVisual: true,
  });
  doc = dom.window.document;
  defineGlobal('window', dom.window);
  defineGlobal('document', dom.window.document);
  defineGlobal('navigator', dom.window.navigator);
  defineGlobal('Node', dom.window.Node);
  defineGlobal('Element', dom.window.Element);
  defineGlobal('HTMLElement', dom.window.HTMLElement);
  defineGlobal('SVGElement', dom.window.SVGElement);
}

export let dom: JSDOM;
export let doc: Document;

/** 与组件内 FOCUSABLE_SELECTOR 同一基准，用于按 DOM 序推导面板焦点边界。 */
export const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export type BarTab = 'wish' | 'do' | 'collect';
export type BarType = 'movie' | 'music' | 'book' | 'game';
type BarComponent =
  (typeof import('@/scenario/douban/components/umm-interest-bar'))['UmmInterestBar'];

export interface BarProps {
  status: number;
  rating: number;
  myTags: string[];
  savedTags: string[];
  hasDo: boolean;
  comment: string;
  loading: boolean;
  error: string;
  type: BarType;
}

export type SaveCall = { tab: BarTab; stars: number; tags: string; comment: string };

/** root=该实例的 .umm-interest-bar；saves=组件自身 emit 的记录；patch=改 props。 */
export interface Bar {
  root: HTMLElement;
  saves: SaveCall[];
  patch(changes: Partial<BarProps>): Promise<void>;
  open(): Promise<void>;
  unmount(): void;
}

type Deps = { vue: typeof import('vue'); UmmInterestBar: BarComponent };
let deps: Promise<Deps> | null = null;
const loadDeps = (): Promise<Deps> =>
  (deps ??= Promise.all([
    import('vue'),
    import('@/scenario/douban/components/umm-interest-bar'),
  ]).then(([vue, bar]) => ({ vue, UmmInterestBar: bar.UmmInterestBar })));

export const live: Bar[] = [];

export async function mountMany(count: number, overrides: Partial<BarProps> = {}): Promise<Bar[]> {
  if (!dom) {
    throw new Error('interest-bar-fixture: call setupInterestBarDom() at spec module scope');
  }
  const { vue, UmmInterestBar } = await loadDeps();
  const state = vue.reactive<BarProps>({
    status: 0,
    rating: 0,
    myTags: [],
    savedTags: [],
    hasDo: false,
    comment: '',
    loading: false,
    error: '',
    type: 'movie',
    ...overrides,
  });
  const savesByIndex: SaveCall[][] = Array.from({ length: count }, () => []);
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const app = vue.createApp({
    render: () =>
      vue.h(
        'div',
        { class: 'bar-host' },
        Array.from({ length: count }, (_unused, index) =>
          vue.h(UmmInterestBar, {
            key: index,
            status: state.status,
            rating: state.rating,
            myTags: state.myTags,
            savedTags: state.savedTags,
            hasDo: state.hasDo,
            comment: state.comment,
            loading: state.loading,
            error: state.error,
            type: state.type,
            onSave: (...args: unknown[]) => {
              const [tab, stars, tags, comment] = args as [BarTab, number, string, string];
              savesByIndex[index]!.push({ tab, stars, tags, comment });
            },
          }),
        ),
      ),
  });
  app.mount(container);
  const roots = Array.from(container.querySelectorAll<HTMLElement>('.umm-interest-bar'));
  if (roots.length !== count) throw new Error(`expected ${count} bars, got ${roots.length}`);
  let detached = false;
  const bars: Bar[] = [];
  const detach = () => {
    if (detached) return;
    detached = true;
    app.unmount();
    container.remove();
    for (const bar of bars) {
      const at = live.indexOf(bar);
      if (at >= 0) live.splice(at, 1);
    }
  };
  roots.forEach((root, index) => {
    bars.push({
      root,
      saves: savesByIndex[index]!,
      patch: async (changes) => {
        Object.assign(state, changes);
        await vue.nextTick();
      },
      open: async () => {
        q(root, '.umm-mark-btn').click();
        await flush();
      },
      unmount: detach,
    });
  });
  live.push(...bars);
  return bars;
}

export const mountBar = async (overrides: Partial<BarProps> = {}): Promise<Bar> =>
  (await mountMany(1, overrides))[0]!;

/** 渲染 flush + watch(open) 内 nextTick 的微任务全部走完。 */
export const flush = (): Promise<void> =>
  new Promise((resolve) => dom.window.setTimeout(resolve, 0));

export function q<E extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): E {
  const el = root.querySelector<E>(selector);
  if (!el) throw new Error(`fixture element missing: ${selector}`);
  return el;
}

export function qa<E extends Element = HTMLElement>(root: ParentNode, selector: string): E[] {
  return Array.from(root.querySelectorAll<E>(selector));
}

export function attr(el: Element, name: string): string {
  const value = el.getAttribute(name);
  if (!value) throw new Error(`attribute missing: ${name}`);
  return value;
}

export const text = (el: Element): string => el.textContent ?? '';

/** 状态序列：断言用类名而非文案。 */
export const flags = (root: ParentNode, base: string, active: string): boolean[] =>
  qa(root, base).map((el) => el.classList.contains(active));

/** Dialog status segments (wish / do / collect), shared by both specs. */
export const picks = (bar: Bar): HTMLElement[] => qa(bar.root, '.umm-dialog-pick');

export const activePickIndex = (bar: Bar): number =>
  flags(bar.root, '.umm-dialog-pick', 'umm-dialog-pick--active').indexOf(true);

export function pressKey(target: EventTarget, key: string, shift = false): KeyboardEvent {
  const init: KeyboardEventInit = { key, bubbles: true, cancelable: true, shiftKey: shift };
  const event = new dom.window.KeyboardEvent('keydown', init);
  target.dispatchEvent(event);
  return event;
}

/** 模拟用户打字：jsdom 不会因赋值 `.value` 自发 input，必须显式派发事件。 */
export function simulateText(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}
