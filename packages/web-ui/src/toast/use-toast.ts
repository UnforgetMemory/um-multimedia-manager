/**
 * 轻提示队列（全局单例）：任何模块可 `pushToast()`，由 `<UiToaster />` 统一渲染。
 *
 * 设计取舍：不依赖 Vue 插件注入（应用只有一个 store，避免 provide/inject 样板）；
 * 队列是模块级 ref，测试可直接操作。定时器按条登记，dismiss 时清理，防泄漏。
 */
import { readonly, ref } from 'vue';

export type ToastTone = 'info' | 'success' | 'warn' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  /** 可选的粗体标题行（富反馈：标题 + 明细两行；纯消息提示只用 message）。 */
  title?: string;
  tone: ToastTone;
  /** 可选的行动按钮文案（如「撤销」）：点击后关闭该条并执行 onAction。 */
  actionLabel?: string;
  onAction?: () => void;
  /**
   * 常驻条目：超同屏上限时**优先淘汰非 sticky**（长任务进度/不可错过的反馈不被后续提示顶掉）。
   * 全部都是 sticky 时仍按最旧淘汰（避免无限堆积）。
   */
  sticky?: boolean;
}

export interface ToastOptions {
  tone?: ToastTone;
  /** 可选的粗体标题行（富反馈：标题 + 明细；message 始终是主体文案）。 */
  title?: string;
  /** 毫秒；≤0 表示不自动关闭。 */
  duration?: number;
  /** 行动按钮文案；点击即关闭该条并执行 onAction（如撤销刚完成的操作）。 */
  actionLabel?: string;
  onAction?: () => void;
  /** 常驻条目：超上限时优先淘汰非 sticky（长任务进度提示用）。 */
  sticky?: boolean;
}

const items = ref<ToastItem[]>([]);
const timers = new Map<number, ReturnType<typeof setTimeout>>();
/** 暂停时保存的剩余毫秒（未暂停的条目不在表里）。 */
const remaining = new Map<number, number>();
/** 自动关闭的绝对截止时间（用于暂停时换算剩余时间）。 */
const deadlines = new Map<number, number>();
/** 暂停引用计数：hover 与 focus 可能同时成立，成对调用是调用方的责任。 */
let pauseCount = 0;
let nextId = 1;

/** 只读队列（供 UiToaster 渲染；外部不要直接改）。 */
export const toasts = readonly(items);

/**
 * 同屏上限：超过就顶掉最旧的一条。
 * 为什么必须有：容器是 `fixed bottom-5` 的自底向上堆叠，没有上限时连续报错（例如批量导入失败）
 * 会把队列顶出视口上沿——看不到、也点不到关闭钮；同时 aria-live 区域会被瞬间灌满。
 */
export const MAX_TOASTS = 5;

export function pushToast(message: string, options: ToastOptions = {}): number {
  const id = nextId++;
  const tone = options.tone ?? 'info';
  // 带行动按钮的提示给更长停留（默认 6s）：用户需要读完并决定是否撤销。
  const duration = options.duration ?? (options.actionLabel ? 6000 : 3000);
  const next = [
    ...items.value,
    {
      id,
      message,
      tone,
      ...(options.title ? { title: options.title } : {}),
      ...(options.actionLabel
        ? { actionLabel: options.actionLabel, onAction: options.onAction }
        : {}),
      ...(options.sticky ? { sticky: true } : {}),
    },
  ];
  // 超上限：优先淘汰最旧的**非 sticky** 条目；全 sticky 时退化为淘汰最旧（仍清定时器防泄漏）
  while (next.length > MAX_TOASTS) {
    let dropIndex = next.findIndex((item) => item.sticky !== true);
    if (dropIndex < 0) dropIndex = 0;
    const [dropped] = next.splice(dropIndex, 1);
    if (!dropped) break;
    const timer = timers.get(dropped.id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(dropped.id);
    }
  }
  items.value = next;
  if (duration > 0) {
    // 暂停期间新进的提示直接记剩余时间、不排定时器：否则「浮层已打开→再弹提示」会绕过
    // 暂停（此前只有 pauseToasts 调用时才冻结旧条目，新条目照常倒计时——e2e 拉长等待后暴露）。
    if (pauseCount > 0) remaining.set(id, duration);
    else schedule(id, duration);
  }
  return id;
}

/** 排一个自动关闭定时器，并登记剩余时间/截止时间（暂停时据此换算）。 */
function schedule(id: number, ms: number): void {
  const previous = timers.get(id);
  if (previous !== undefined) clearTimeout(previous);
  remaining.delete(id);
  deadlines.set(id, Date.now() + ms);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      deadlines.delete(id);
      dismissToast(id);
    }, ms),
  );
}

export function dismissToast(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
  remaining.delete(id);
  deadlines.delete(id);
  items.value = items.value.filter((item) => item.id !== id);
}

/** 测试/登出等场景清空全部。 */
export function clearToasts(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  remaining.clear();
  deadlines.clear();
  pauseCount = 0;
  items.value = [];
}

/**
 * 暂停自动关闭（悬停或聚焦到提示栈时调用）——WCAG 2.2.1「Timing Adjustable」：
 * 用户正在阅读时不该继续倒计时。引用计数，支持 hover 与 focus 同时成立。
 */
export function pauseToasts(): void {
  pauseCount += 1;
  if (pauseCount > 1) return;
  const now = Date.now();
  for (const [id, timer] of timers) {
    clearTimeout(timer);
    timers.delete(id);
    remaining.set(id, Math.max(0, (deadlines.get(id) ?? now) - now));
    deadlines.delete(id);
  }
}

/** 恢复倒计时（与 pauseToasts 成对调用）；剩余为 0 的立即关闭。 */
export function resumeToasts(): void {
  if (pauseCount === 0) return;
  pauseCount -= 1;
  if (pauseCount > 0) return;
  for (const [id, ms] of [...remaining]) {
    remaining.delete(id);
    if (!items.value.some((item) => item.id === id)) continue;
    if (ms <= 0) {
      dismissToast(id);
      continue;
    }
    schedule(id, ms);
  }
}
