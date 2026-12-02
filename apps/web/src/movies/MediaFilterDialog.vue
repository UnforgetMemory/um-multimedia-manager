<script setup lang="ts">
/**
 * 搜索与筛选 Modal：页面只保留精简工具栏，把搜索/状态/排序/题材/评分/标注全部收进来。
 * 筛选实时生效（关闭后列表保持），底部「完成」关闭。
 */
import { useI18n } from '../i18n';
import { UiButton, UiDialog } from '@umm/web-ui';
import type { MarkSummary } from '@umm/contracts/api-marks';
import type { MediaFilters } from './use-media-filters';
import MediaFilterPanel from './MediaFilterPanel.vue';

interface FilterOption {
  value: string;
  label: string;
}

interface GenreOption {
  value: string;
  count: number;
}

defineProps<{
  open: boolean;
  filters: MediaFilters;
  searchInput: string;
  statusOptions: FilterOption[];
  sortOptions: FilterOption[];
  genreOptions: GenreOption[];
  genreFilterLabel: string;
  showRatingFilter: boolean;
  ratingOptions: FilterOption[];
  marks: MarkSummary[];
}>();

const emit = defineEmits<{
  close: [];
  'update:searchInput': [value: string];
  'update:status': [value: string];
  'update:sort': [value: string];
  'update:minRating': [value: string];
  toggleGenre: [genre: string];
  toggleMark: [id: string];
  clearMarks: [];
  clearClient: [];
}>();

const { t } = useI18n();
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
      :genre-options="genreOptions"
      :genre-filter-label="genreFilterLabel"
      :show-rating-filter="showRatingFilter"
      :rating-options="ratingOptions"
      :marks="marks"
      @update:search-input="emit('update:searchInput', $event)"
      @update:status="emit('update:status', $event)"
      @update:sort="emit('update:sort', $event)"
      @update:min-rating="emit('update:minRating', $event)"
      @toggle-genre="emit('toggleGenre', $event)"
      @toggle-mark="emit('toggleMark', $event)"
      @clear-marks="emit('clearMarks')"
      @clear-client="emit('clearClient')"
    />

    <div class="mv-filter-dialog-actions">
      <UiButton variant="secondary" @click="emit('close')">{{ t('common.done') }}</UiButton>
    </div>
  </UiDialog>
</template>
