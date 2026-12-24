/** 类型化筛选的标签/评分门槛客户端配置；题材选项已由服务端 facets 提供。 */
import { computed, watch } from 'vue';
import type { MediaFilters } from './use-media-filters';

type Translate = (key: string, named?: Record<string, unknown>) => string;

export function useMediaClientFilters(options: { filters: MediaFilters; t: Translate }) {
  const { filters, t } = options;

  const genreFilterLabel = computed(() => {
    if (filters.kind === 'music') return t('mv.detail.genres.music');
    if (filters.kind === 'book') return t('mv.detail.genres.book');
    if (filters.kind === 'product') return t('mv.filters.category');
    return t('mv.detail.genres');
  });

  /** 商品没有评分语义，评分门槛只在影视/音乐/图书/游戏出现。 */
  const showRatingFilter = computed(() => filters.kind !== 'product');

  const ratingOptions = computed(() => [
    { value: '', label: t('mv.filters.ratingAny') },
    ...[6, 7, 8, 9].map((n) => ({ value: String(n), label: t('mv.filters.ratingAtLeast', { n }) })),
  ]);

  function toggleGenre(genre: string): void {
    const next = new Set(filters.genres);
    if (next.has(genre)) next.delete(genre);
    else next.add(genre);
    filters.genres = next;
  }

  function clearClientFilters(): void {
    filters.genres = new Set();
    filters.minRating = '';
    filters.platform = '';
    filters.year = '';
    filters.decade = '';
  }

  function clearPlatformFilter(): void {
    filters.platform = '';
  }

  /** 切类型后清掉上一个类型的题材/评分筛选，避免「选中项在新类型不存在」。 */
  watch(
    () => filters.kind,
    () => clearClientFilters(),
  );

  return {
    genreFilterLabel,
    showRatingFilter,
    ratingOptions,
    toggleGenre,
    clearClientFilters,
    clearPlatformFilter,
  };
}
