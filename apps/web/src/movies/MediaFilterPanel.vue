<script setup lang="ts">
/**
 * 媒体库筛选面板：主行（搜索/状态/排序/动作）+ 类型化题材/评分 + 标注。
 * 从 MoviesView 抽出（尺寸门禁）；子组件只发事件，不改父状态。
 */
import { computed } from 'vue';
import { useI18n } from '../i18n';
import { UiButton, UiChip, UiIcon, UiInput, UiSegmentedControl, UiSelect } from '@umm/web-ui';
import type { MarkSummary } from '@umm/contracts/api-marks';
import type { MediaFilters } from './use-media-filters';
import ShortcutsHelp from './ShortcutsHelp.vue';

interface FilterOption {
  value: string;
  label: string;
}

interface GenreOption {
  value: string;
  count: number;
}

const props = withDefaults(
  defineProps<{
    filters: MediaFilters;
    searchInput: string;
    statusOptions: FilterOption[];
    sortOptions: FilterOption[];
    genreOptions: GenreOption[];
    genreFilterLabel: string;
    showRatingFilter: boolean;
    ratingOptions: FilterOption[];
    yearOptions: FilterOption[];
    decadeOptions: FilterOption[];
    platformOptions: FilterOption[];
    marks: MarkSummary[];
    /** 嵌入 Modal 时隐藏页面级动作（管理标注/创建/快捷键），只保留检索筛选。 */
    showActions?: boolean;
    /** 去掉页面面板的 margin/边框/背景，贴合 Dialog 内层。 */
    embedded?: boolean;
  }>(),
  { showActions: true, embedded: false },
);

const emit = defineEmits<{
  'update:searchInput': [value: string];
  'update:status': [value: string];
  'update:sort': [value: string];
  'update:minRating': [value: string];
  'update:year': [value: string];
  'update:decade': [value: string];
  'update:platform': [value: string];
  manage: [];
  create: [];
  toggleGenre: [genre: string];
  toggleMark: [id: string];
  clearMarks: [];
  clearClient: [];
  clearPlatform: [];
}>();

const { t } = useI18n();

const createLabel = computed(() => t('mv.create.open'));
</script>

<template>
  <section
    :class="['mv-filter-panel', { 'mv-filter-panel--embedded': embedded }]"
    :aria-label="t('mv.filters.panel')"
  >
    <div class="mv-filters mv-filters-main">
      <UiInput
        :model-value="searchInput"
        clearable
        :clear-label="t('common.clear')"
        class="mv-search"
        shape="pill"
        type="search"
        :placeholder="t('mv.filters.search')"
        :aria-label="t('mv.filters.search')"
        aria-keyshortcuts="/"
        @update:model-value="emit('update:searchInput', $event)"
      >
        <template #prefix>
          <UiIcon name="search" :size="14" />
        </template>
      </UiInput>

      <UiSegmentedControl
        :model-value="filters.status"
        class="mv-status-tabs"
        :options="statusOptions"
        :aria-label="t('mv.filters.status')"
        @update:model-value="emit('update:status', $event)"
      />

      <UiSelect
        :model-value="filters.sort"
        class="mv-filter-select"
        shape="pill"
        :options="sortOptions"
        :aria-label="t('mv.filters.sort')"
        @update:model-value="emit('update:sort', $event)"
      />

      <span class="mv-spacer" />

      <template v-if="showActions">
        <UiButton variant="secondary" @click="emit('manage')">
          {{ t('mv.marks.manage') }}
        </UiButton>
        <UiButton
          variant="primary"
          aria-keyshortcuts="n"
          :title="t('mv.create.shortcutHint')"
          @click="emit('create')"
        >
          ＋ {{ createLabel }}
        </UiButton>
        <ShortcutsHelp />
      </template>
    </div>

    <div
      v-if="
        genreOptions.length > 0 ||
        showRatingFilter ||
        yearOptions.length > 0 ||
        decadeOptions.length > 0
      "
      class="mv-filters mv-filter-meta"
    >
      <div
        v-if="genreOptions.length > 0"
        class="mv-filter-group"
        role="group"
        :aria-label="genreFilterLabel"
      >
        <span class="mv-filter-label">{{ genreFilterLabel }}</span>
        <UiChip
          v-for="genre in genreOptions"
          :key="genre.value"
          :pressed="filters.genres.has(genre.value)"
          :count="genre.count"
          :data-genre-filter="genre.value"
          @click="emit('toggleGenre', genre.value)"
        >
          {{ genre.value }}
        </UiChip>
      </div>

      <div
        v-if="showRatingFilter"
        class="mv-filter-group"
        role="group"
        :aria-label="t('mv.filters.rating')"
      >
        <span class="mv-filter-label">{{ t('mv.filters.rating') }}</span>
        <UiSelect
          :model-value="filters.minRating"
          class="mv-filter-select mv-rating-filter"
          shape="pill"
          :options="ratingOptions"
          :aria-label="t('mv.filters.rating')"
          @update:model-value="emit('update:minRating', $event)"
        />
      </div>

      <div
        v-if="yearOptions.length > 0"
        class="mv-filter-group"
        role="group"
        :aria-label="t('mv.filters.year')"
      >
        <span class="mv-filter-label">{{ t('mv.filters.year') }}</span>
        <UiSelect
          :model-value="filters.year"
          class="mv-filter-select"
          shape="pill"
          :options="[{ value: '', label: t('mv.filters.yearAny') }, ...yearOptions]"
          :aria-label="t('mv.filters.year')"
          @update:model-value="emit('update:year', $event)"
        />
      </div>

      <div
        v-if="decadeOptions.length > 0"
        class="mv-filter-group"
        role="group"
        :aria-label="t('mv.filters.decade')"
      >
        <span class="mv-filter-label">{{ t('mv.filters.decade') }}</span>
        <UiSelect
          :model-value="filters.decade"
          class="mv-filter-select"
          shape="pill"
          :options="[{ value: '', label: t('mv.filters.decadeAny') }, ...decadeOptions]"
          :aria-label="t('mv.filters.decade')"
          @update:model-value="emit('update:decade', $event)"
        />
      </div>

      <div v-if="filters.platform !== ''" class="mv-filter-group" role="group">
        <span class="mv-filter-label">{{ t('mv.filters.platform') }}</span>
        <UiChip :pressed="true" @click="emit('clearPlatform')">
          {{ filters.platform }}
        </UiChip>
      </div>
      <div v-if="platformOptions.length > 0" class="mv-filter-group" role="group">
        <span class="mv-filter-label">{{ t('mv.filters.platform') }}</span>
        <UiSelect
          :model-value="filters.platform"
          class="mv-filter-select"
          shape="pill"
          :options="[{ value: '', label: t('mv.filters.platformAny') }, ...platformOptions]"
          :aria-label="t('mv.filters.platform')"
          @update:model-value="emit('update:platform', $event)"
        />
      </div>

      <UiButton
        v-if="
          filters.genres.size > 0 ||
          filters.minRating !== '' ||
          filters.year !== '' ||
          filters.decade !== '' ||
          filters.platform !== ''
        "
        variant="ghost"
        size="sm"
        class="mv-filter-reset"
        @click="emit('clearClient')"
      >
        {{ t('mv.wall.clearFilters') }}
      </UiButton>
    </div>

    <div v-if="marks.length > 0" class="mv-filters mv-filter-marks">
      <span class="mv-filter-label">{{ t('mv.detail.marks') }}</span>
      <UiChip :pressed="filters.markIds.size === 0" @click="emit('clearMarks')">
        {{ t('mv.marks.all') }}
      </UiChip>
      <UiChip
        v-for="mark in marks"
        :key="mark.id"
        :color="mark.color ?? undefined"
        :data-mark-filter="mark.id"
        :count="mark.usageCount"
        :pressed="filters.markIds.has(mark.id)"
        @click="emit('toggleMark', mark.id)"
      >
        {{ mark.name }}
      </UiChip>
    </div>
  </section>
</template>
