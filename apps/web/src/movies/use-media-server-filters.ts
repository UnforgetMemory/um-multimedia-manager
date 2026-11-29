/**
 * 服务端筛选联动：标注 / 题材 / 评分变化时重新取数。
 *
 * 这些过滤原先是客户端对「已加载页」过滤——库超过单页时会漏掉未加载的命中项，
 * 并谎报「没有匹配」。现在过滤下沉到 SQL（`GET /api/media?markIds&genres&minRating`），
 * 本 composable 只负责「筛选面变了就重取」，并避免重复请求。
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
    return `${marks}|${genres}|${filters.minRating}`;
  });

  let loaded = '';

  /** 记录「已按此签名取过数」，避免与其它 load 路径重复请求。 */
  function markLoaded(): void {
    loaded = signature.value;
  }

  watch(signature, (next) => {
    if (next === loaded) return;
    reload();
  });

  return { signature, markLoaded };
}
