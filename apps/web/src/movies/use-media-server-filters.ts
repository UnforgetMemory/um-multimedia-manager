/**
 * 服务端筛选联动：标注 / 题材 / 评分变化时重新取数。
 *
 * 这些过滤原先是客户端对「已加载页」过滤——库超过单页时会漏掉未加载的命中项，
 * 并谎报「没有匹配」。现在过滤下沉到 SQL（`GET /api/media?markIds&genres&minRating`），
 * 本 composable 只负责「筛选面变了就重取」，并避免重复请求。
 *
 * ADR-093: `loaded` 记录「当前展示的数据对应哪个筛选面」。只在请求成功回写，
 * 因此必须同时跟踪在途请求（`pending`）——否则 A→B→A 时，回到 A 会把「已加载」
 * 误判为无需重取，而在途的 B 响应到达后被记成 A，界面显示 B 的数据、筛选器却是 A。
 */
import { computed, watch } from 'vue';
import type { MediaFilters } from './use-media-filters';

export function useMediaServerFilters(options: {
  filters: MediaFilters;
  /** 重新取第一页（replace 语义）。 */
  reload: () => void;
}) {
  const { filters, reload } = options;

  /** 筛选面签名：顺序无关（Set 排序后拼接），值不变则不重取。 */
  const signature = computed(() => {
    const marks = [...filters.markIds].sort().join(',');
    const genres = [...filters.genres].sort().join(',');
    return `${marks}|${genres}|${filters.minRating}|${filters.platform}|${filters.year}|${filters.decade}`;
  });

  let loaded = '';
  /** Signature of the in-flight reload; empty when idle. */
  let pending = '';

  /** Record that the current signature's data is on screen. */
  function markLoaded(): void {
    loaded = signature.value;
    pending = '';
  }

  watch(signature, (next) => {
    // Already showing this exact filter set and nothing is in flight → nothing to do.
    // With a request in flight we must reload even when returning to the loaded
    // signature, otherwise the stale response would be accepted under the wrong filter.
    if (next === loaded && pending === '') return;
    pending = next;
    reload();
  });

  return { signature, markLoaded };
}
