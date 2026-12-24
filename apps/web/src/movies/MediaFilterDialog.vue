<script setup lang="ts">
/**
 * 搜索与筛选 Modal：页面只保留精简工具栏，把搜索/状态/排序/题材/评分/标注全部收进来。
 * 筛选实时生效（关闭后列表保持），底部「完成」关闭。
 */
import { computed } from 'vue';
import { useI18n } from '../i18n';
import { UiButton, UiDialog } from '@umm/web-ui';
import type { MarkSummary } from '@umm/contracts/api-marks';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MediaFilters } from './use-media-filters';
import MediaFilterPanel from './MediaFilterPanel.vue';
import { useMediaFacets } from './use-media-facets';
import { fallbackGenreOptions, fallbackYearOptions } from './facet-fallbacks';

interface FilterOption {
  value: string;
  label: string;
}

interface GenreOption {
  value: string;
  count: number;
}

const props = defineProps<{
  open: boolean;
  filters: MediaFilters;
  searchInput: string;
  statusOptions: FilterOption[];
  sortOptions: FilterOption[];
  genreFilterLabel: string;
  showRatingFilter: boolean;
  ratingOptions: FilterOption[];
  marks: MarkSummary[];
  entries: MediaEntryResponse[];
}>();

const emit = defineEmits<{
  close: [];
  'update:searchInput': [value: string];
  'update:status': [value: string];
  'update:sort': [value: string];
  'update:minRating': [value: string];
  'update:year': [value: string];
  'update:decade': [value: string];
  'update:platform': [value: string];
  toggleGenre: [genre: string];
  toggleMark: [id: string];
  clearMarks: [];
  clearClient: [];
  clearPlatform: [];
}>();

const { t } = useI18n();
const {
  facets,
  yearOptions: facetYearOptions,
  platformOptions: facetPlatformOptions,
} = useMediaFacets({
  kind: () => props.filters.kind,
});
const yearOptions = computed(() =>
  facetYearOptions.value.length > 0 ? facetYearOptions.value : fallbackYearOptions(props.entries),
);
const decadeOptions = computed<FilterOption[]>(() => {
  const decades = new Set<number>();
  for (const option of yearOptions.value) {
    const year = Number(option.value);
    if (Number.isInteger(year)) decades.add(Math.floor(year / 10) * 10);
  }
  return [...decades]
    .sort((a, b) => b - a)
    .map((decade) => ({ value: String(decade), label: `${decade}–${decade + 9}` }));
});
const platformOptions = computed<FilterOption[]>(() => {
  if (facetPlatformOptions.value.length > 0) return facetPlatformOptions.value;
  const values = new Set<string>();
  for (const entry of props.entries) {
    for (const link of entry.links) values.add(link.platform);
  }
  return [...values].sort().map((platform) => ({ value: platform, label: platform }));
});

/**
 * 题材选项来自服务端 facets（不是已加载页）；保留已选但不在 Top14 的项，
 * 否则筛选生效后 chip 会消失。计数用全库（比“当前页计数”更诚实）。
 */
const facetGenreOptions = computed<GenreOption[]>(() => {
  if (facets.value.genres.length === 0) {
    return fallbackGenreOptions(props.entries, props.filters.genres);
  }
  const counts = new Map(facets.value.genres.map((item) => [item.genre, item.count]));
  const top = [...facets.value.genres]
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre))
    .slice(0, 14)
    .map((item) => ({ value: item.genre, count: item.count }));
  for (const selected of props.filters.genres) {
    if (!top.some((item) => item.value === selected)) {
      top.push({ value: selected, count: counts.get(selected) ?? 0 });
    }
  }
  return top;
});
</script>

<template>
  <UiDialog
    :open="open"
    :title="t('mv.filters.panel')"
    width="md"
    panel-class="mv-filter-dialog"
    initial-focus="first"
    @close="emit('close')"
  >
    <MediaFilterPanel
      embedded
      :show-actions="false"
      :filters="filters"
      :search-input="searchInput"
      :status-options="statusOptions"
      :sort-options="sortOptions"
      :genre-options="facetGenreOptions"
      :genre-filter-label="genreFilterLabel"
      :show-rating-filter="showRatingFilter"
      :rating-options="ratingOptions"
      :year-options="yearOptions"
      :decade-options="decadeOptions"
      :platform-options="platformOptions"
      :marks="marks"
      @update:search-input="emit('update:searchInput', $event)"
      @update:status="emit('update:status', $event)"
      @update:sort="emit('update:sort', $event)"
      @update:min-rating="emit('update:minRating', $event)"
      @update:year="emit('update:year', $event)"
      @update:decade="emit('update:decade', $event)"
      @update:platform="emit('update:platform', $event)"
      @toggle-genre="emit('toggleGenre', $event)"
      @toggle-mark="emit('toggleMark', $event)"
      @clear-marks="emit('clearMarks')"
      @clear-client="emit('clearClient')"
      @clear-platform="emit('clearPlatform')"
    />

    <div class="mv-filter-dialog-actions">
      <UiButton variant="secondary" @click="emit('close')">{{ t('common.done') }}</UiButton>
    </div>
  </UiDialog>
</template>
