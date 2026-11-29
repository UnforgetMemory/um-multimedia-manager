/**
 * 测量原语：把 UiTabs / UiSegmentedControl / UiTable 三处重复的「挂载首测 + ResizeObserver +
 * 字体就绪复测 + 依赖变化复测 + 卸载清理」收口。
 *
 * 只拥有**触发时机与生命周期**；几何计算留在消费方（各原语的坐标语义不同：
 * Tabs 用 offset 对齐下划线、Segmented 扣掉容器边框、Table 量滚动溢出/末端）。
 * 抽取值：三处各有一份逐行相同但容易漂移的 observe/watch 脚手架（含一个真缺陷面：
 * 漏 disconnect 会让探针的监听器泄漏守卫变红——`ui-cleanup.mjs`）。
 */
import { nextTick, onBeforeUnmount, onMounted, watch } from 'vue';

export interface MeasuredElementOptions {
  /** 依赖源：变化后在 nextTick 重新测量（如激活项下标 / 列表长度）。 */
  watchSources?: () => unknown;
  /** 字体就绪后再测一次（默认 true：字体替换会改变文本宽度与换行）。 */
  afterFonts?: boolean;
  /** window resize 时也重测（默认 false：ResizeObserver 已覆盖尺寸变化；滚动容器除外）。 */
  windowResize?: boolean;
}

export function useMeasuredElement(
  target: () => HTMLElement | null,
  measure: () => void,
  options: MeasuredElementOptions = {},
): void {
  const { watchSources, afterFonts = true, windowResize = false } = options;
  let observer: ResizeObserver | null = null;

  onMounted(() => {
    measure();
    const element = target();
    if (typeof ResizeObserver !== 'undefined' && element) {
      observer = new ResizeObserver(() => measure());
      observer.observe(element);
    }
    if (afterFonts) void globalThis.document?.fonts?.ready.then(() => measure());
    if (windowResize) window.addEventListener('resize', measure);
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    if (windowResize) window.removeEventListener('resize', measure);
  });

  if (watchSources) watch(watchSources, () => void nextTick(measure));
}
