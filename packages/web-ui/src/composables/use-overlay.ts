/**
 * 浮层行为基元：焦点陷阱、Escape 关闭、背景滚动锁与焦点回归。
 *
 * 只依赖 DOM，不依赖 Vue 组件树之外的框架能力；Dialog / Drawer 共用。
 * 纯函数单独导出，便于 jsdom 级单测钉住 Tab 环绕与可聚焦元素筛选。
 *
 * **叠加语义（多浮层）**：模块级维护打开栈——
 *  - 只有栈顶浮层响应 Escape 与 Tab 环绕（下层浮层不抢键盘）；
 *  - 背景滚动锁按引用计数：第一个浮层打开时锁、最后一个关闭时还原；
 *  - 焦点回归按各浮层自己记录的 previousFocus，关谁回谁。
 */
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { createFocusRetry } from './focus-retry';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** 收集容器内可见、可聚焦的元素（过滤 display:none / visibility:hidden）。 */
export function focusableElements(root: HTMLElement): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
    const style = globalThis.getComputedStyle?.(el);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    return el.tabIndex !== -1;
  });
}

/**
 * 容器所在的 composed tree 中的当前焦点。
 *
 * - light DOM：等价 document.activeElement；
 * - Shadow DOM：document.activeElement 只是 host，必须取 shadowRoot.activeElement，
 *   并继续穿透嵌套 shadow（内容脚本浮层场景）。
 * 焦点逃逸出面板时返回外部元素，由 trapTab 负责拉回边界。
 */
function activeElementIn(root: HTMLElement): Element | null {
  const active = globalThis.document?.activeElement;
  if (active && root.contains(active)) return active;
  const tree = root.getRootNode() as Document | ShadowRoot;
  const treeActive = (tree as unknown as { activeElement?: Element | null }).activeElement ?? null;
  let current: Element | null = treeActive;
  while (current?.shadowRoot?.activeElement) {
    current = current.shadowRoot.activeElement;
  }
  return current;
}

/** Tab / Shift+Tab 在容器内环绕；无循环焦点时把焦点留在容器上；焦点逃逸时拉回边界。 */
export function trapTab(event: KeyboardEvent, root: HTMLElement): void {
  if (event.key !== 'Tab') return;
  const items = focusableElements(root);
  if (items.length === 0) {
    event.preventDefault();
    root.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = activeElementIn(root);
  const inside = active !== null && root.contains(active);
  if (event.shiftKey) {
    if (!inside || active === first) {
      event.preventDefault();
      last?.focus();
      return;
    }
  } else if (!inside || active === last) {
    event.preventDefault();
    first?.focus();
  }
}

interface OverlayEntry {
  onKeydown: (event: KeyboardEvent) => void;
  /** 面板访问器：关闭上层浮层时若原焦点已不可用，回退聚焦到下层面板。 */
  getPanel?: () => HTMLElement | null;
}

/** 应用根：模态浮层打开时整块背景设为 inert（读屏与指针都无法触达）。 */
const APP_ROOT_SELECTOR = '#app, [data-overlay-root]';

function appRoot(): HTMLElement | null {
  const doc = globalThis.document;
  return (doc?.querySelector(APP_ROOT_SELECTOR) as HTMLElement | null) ?? null;
}

/** inert 开关：只动属性，不改样式；根节点不存在时静默跳过（测试环境常见）。 */
function setBackgroundInert(inert: boolean): void {
  const root = appRoot();
  if (!root) return;
  if (inert) root.setAttribute('inert', '');
  else root.removeAttribute('inert');
}

/** 打开中的浮层栈（栈顶 = 最上层，唯一能响应键盘的浮层）。 */
const overlayStack: OverlayEntry[] = [];
/**
 * 当前打开中的浮层数量（响应式）：toast 宿主据此在**模态占据用户**期间暂停自动关闭
 * （WCAG 2.2.1 Timing Adjustable：用户在看模态时，提示不应悄悄消失）。
 */
export const overlayDepth = ref(0);
/** 背景滚动锁引用计数：>0 表示当前有浮层占用滚动锁。 */
let scrollLockCount = 0;
let savedBodyOverflow = '';
let listening = false;

function dispatchKeydown(event: KeyboardEvent): void {
  const top = overlayStack[overlayStack.length - 1];
  top?.onKeydown(event);
}

function acquireScrollLock(): void {
  if (scrollLockCount === 0) {
    savedBodyOverflow = globalThis.document?.body.style.overflow ?? '';
    if (globalThis.document) globalThis.document.body.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
}

function releaseScrollLock(): void {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0 && globalThis.document) {
    globalThis.document.body.style.overflow = savedBodyOverflow;
    savedBodyOverflow = '';
  }
}

/**
 * 非模态浮层（下拉/菜单）入栈：只参与 Escape 的「栈顶优先」派发，不锁滚动、不抢焦点。
 *
 * 为什么需要：Dialog 的 Escape 监听在 document 捕获阶段，若下拉只在触发器上监听 keydown，
 * 事件会先被 Dialog 吃掉——一次 Escape 同时关掉下拉与对话框。把下拉也压入同一栈，
 * 栈顶（下拉）先关，下一次 Escape 才轮到对话框。
 *
 * 返回释放函数；必须在关闭/卸载时调用，避免悬空条目永久占据栈顶。
 */
export function pushOverlayLayer(handler: (event: KeyboardEvent) => void): () => void {
  const entry: OverlayEntry = { onKeydown: handler };
  overlayStack.push(entry);
  overlayDepth.value += 1;
  if (!listening) {
    globalThis.document?.addEventListener('keydown', dispatchKeydown, true);
    listening = true;
  }
  return () => {
    const index = overlayStack.indexOf(entry);
    if (index >= 0) overlayStack.splice(index, 1);
    overlayDepth.value = Math.max(0, overlayDepth.value - 1);
    if (overlayStack.length === 0 && listening) {
      globalThis.document?.removeEventListener('keydown', dispatchKeydown, true);
      listening = false;
    }
  };
}

/**
 * 在浮层打开期间接管键盘与滚动；关闭时恢复焦点与滚动。
 * `panel` 指向浮层根节点（需 tabindex="-1"）。多浮层叠加时只有栈顶生效。
 *
 * `beforeClose` 是关闭闸门：Escape 先问它，返回 `false` 则**不关闭**（例如"有未保存修改"时
 * 弹确认框）。点遮罩/外部关闭按钮的调用方应改用返回的 `requestClose`，保证三条关闭路径同一闸门。
 */
export function useOverlay(
  open: Ref<boolean>,
  close: () => void,
  panel: Ref<HTMLElement | null>,
  beforeClose?: () => boolean,
  /**
   * 初始焦点解析器（可选）：返回 null 时焦点落面板（默认）；
   * 返回元素时落到该元素——危险确认框据此把焦点放到「取消」而非面板。
   */
  resolveInitialFocus?: () => HTMLElement | null,
): { requestClose: () => void } {
  let previousFocus: HTMLElement | null = null;
  let entry: OverlayEntry | null = null;
  /**
   * 是否真的 activate 过。
   * 必须记录：组件以 `open=false` 首次挂载时 watch(immediate) 会调用 deactivate，
   * 若那时也执行 releaseScrollLock()，会把**别的**浮层的滚动锁计数减掉 ——
   * 实测：新建对话框里嵌套一个默认关闭的确认框，打开展示层时 body 滚动锁直接失效。
   */
  let activated = false;

  /** 关闭闸门：beforeClose 返回 false 时保持打开（焦点不丢）。 */
  function requestClose(): void {
    if (beforeClose && !beforeClose()) return;
    close();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      requestClose();
      return;
    }
    const root = panel.value;
    if (root) trapTab(event, root);
  }

  /**
   * 面板由 `v-if="open"` 渲染：activate 的这一刻节点可能还不存在 ⇒ 按帧重试聚焦。
   * 取消语义见 focus-retry.ts：**关闭/卸载必须 cancel**，否则在途重试会把焦点从
   * 用户当前所在位置拽回正在关闭的浮层。
   */
  const focusRetry = createFocusRetry({
    panel: () => panel.value,
    stillActive: () => activated,
    focus: (el) => (resolveInitialFocus?.() ?? el).focus(),
  });

  /**
   * 关闭时「回退到下层浮层」的聚焦重试。
   *
   * 缺陷背景（X129 用 e2e 抓到）：确认框里删除行后关闭，原焦点（行按钮）已随数据
   * 刷新移除，于是回退聚焦下层管理框——但那次 `getPanel()` **只读一次**：删除触发的
   * 重渲染可能让面板 ref 在这一瞬间为 null，于是回退静默落空，焦点停在 `body`，
   * 后续再无补救（e2e 等 5s 也等不到）。表现为「负载下偶发、单跑必过」。
   * 改为按帧重试，与初始聚焦同一套取消语义。
   */
  const fallbackFocusRetry = createFocusRetry({
    panel: () => overlayStack[overlayStack.length - 1]?.getPanel?.() ?? null,
    stillActive: () => overlayStack.length > 0,
    focus: (el) => el.focus?.(),
    // 窗口 ≈ 1s（60 × 16ms）。原来只有 20 次 ≈ 320ms，全量高负载下下层管理框的
    // 重渲染可能超过它，于是回退静默落空、焦点停在 body（X147 全量实测复现）。
    // 这是在「等一个不可观测的异步过程完成」，没有干净的 API 可问，故取经验上界；
    // 一旦面板可用就立刻 return，正常情况下第一次尝试即成功，慢路径不付代价。
    maxAttempts: 60,
    intervalMs: 16,
  });

  function activate(): void {
    if (activated) return;
    activated = true;
    // 新浮层打开时，任何在途的「焦点回退」都必须让位——否则会把焦点从刚打开的
    // 对话框拽回下层（与 focusRetry 的取消语义同源）。
    fallbackFocusRetry.cancel();
    previousFocus = (globalThis.document?.activeElement as HTMLElement | null) ?? null;
    entry = { onKeydown, getPanel: () => panel.value };
    overlayStack.push(entry);
    overlayDepth.value += 1;
    acquireScrollLock();
    if (overlayStack.length === 1) setBackgroundInert(true);
    if (!listening) {
      globalThis.document?.addEventListener('keydown', dispatchKeydown, true);
      listening = true;
    }
    void nextTick(() => focusRetry.start());
  }

  function deactivate(): void {
    if (!activated) return;
    activated = false;
    focusRetry.cancel();
    if (entry) {
      const index = overlayStack.indexOf(entry);
      if (index >= 0) overlayStack.splice(index, 1);
      entry = null;
    }
    overlayDepth.value = Math.max(0, overlayDepth.value - 1);
    if (overlayStack.length === 0) setBackgroundInert(false);
    releaseScrollLock();
    if (overlayStack.length === 0 && listening) {
      globalThis.document?.removeEventListener('keydown', dispatchKeydown, true);
      listening = false;
    }
    const prevFocus = previousFocus;
    previousFocus = null;
    const prevUsable = prevFocus !== null && prevFocus.isConnected && !prevFocus.closest('[inert]');
    if (prevUsable) {
      prevFocus.focus?.();
      return;
    }
    // 场景：在确认框里删除行后，上一焦点（行按钮）已随数据刷新移除，确认框关闭时
    // 原焦点不可用 → 焦点会掉到 body，模态仍开但键盘用户暂时失去焦点锚点。
    // 回退聚焦下层浮层（管理框）面板，保持「焦点始终在栈顶可用浮层内」。
    //
    // 注意：这里**不能**只读一次面板 ref——删除行后管理框会重渲染，ref 可能瞬间为
    // null（e2e 抓到的偶发失败根因见 fallbackFocusRetry 注释）。
    if (overlayStack.length > 0) void nextTick(() => fallbackFocusRetry.start());
  }

  watch(open, (value) => (value ? activate() : deactivate()), { immediate: true });

  onBeforeUnmount(() => {
    fallbackFocusRetry.cancel();
    if (open.value) deactivate();
  });

  return { requestClose };
}
