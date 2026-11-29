/** 客户端类型化筛选：题材/流派/分类（多选）与评分门槛；服务端只负责 kind/status/q/sort。 */
import { computed, watch } from 'vue';
import type { Ref } from 'vue';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MediaFilters } from './use-media-filters';

type Translate = (key: string, named?: Record<string, unknown>) => string;

export function useMediaClientFilters(options: {
  entries: Ref<MediaEntryResponse[]>;
  filters: MediaFilters;
  t: Translate;
}) {
  const { entries, filters, t } = options;

  /** 类型化题材筛选：按当前条目集统计；流派/分类/题材由类型决定标签。 */
  const genreOptions = computed(() => {
    const counts = new Map<string, number>();
    for (const entry of entries.value) {
      for (const genre of entry.media.genres ?? []) {
        if (!genre) continue;
        counts.set(genre, (counts.get(genre) ?? 0) + 1);
      }
    }
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 14)
      .map(([value, count]) => ({ value, count }));
    // 选中的项即使不在 top14 也保留，避免「筛选生效但 chip 消失」。
    for (const selectedGenre of filters.genres) {
      if (!top.some((option) => option.value === selectedGenre)) {
        top.push({ value: selectedGenre, count: counts.get(selectedGenre) ?? 0 });
      }
    }
    return top;
  });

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
  }

  /** 切类型后清掉上一个类型的题材/评分筛选，避免「选中项在新类型不存在」。 */
  watch(
    () => filters.kind,
    () => clearClientFilters(),
  );

  return {
    genreOptions,
    genreFilterLabel,
    showRatingFilter,
    ratingOptions,
    toggleGenre,
    clearClientFilters,
  };
}
