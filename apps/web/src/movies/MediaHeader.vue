<script setup lang="ts">
/** 媒体库页头：Hero 统计 + 类型 Tab + 精简工具栏（搜索/筛选 Modal 入口与页面动作）。 */
import { computed } from 'vue';
import { useI18n } from '../i18n';
import { UiButton, UiIcon, UiSegmentedControl, UiTooltip } from '@umm/web-ui';
import type { MediaKind } from './use-media-filters';
import ShortcutsHelp from './ShortcutsHelp.vue';

interface FilterOption {
  value: string;
  label: string;
}

const props = defineProps<{
  kind: MediaKind;
  kindOptions: FilterOption[];
  heroStats: { total: string; watched: string; marks: string; average: string };
  searchInput: string;
  activeFilterCount: number;
  createLabel: string;
}>();

const emit = defineEmits<{
  'update:kind': [value: string];
  filter: [];
  manage: [];
  create: [];
}>();

const { t } = useI18n();

const kindModel = computed({
  get: (): string => props.kind,
  set: (value: string) => emit('update:kind', value),
});
</script>

<template>
  <header class="mv-hero">
    <div>
      <h2>{{ t('nav.movies') }}</h2>
    </div>
    <div class="mv-hero-stats">
      <div>
        <b>{{ heroStats.total }}</b>
        <span>{{ t('mv.hero.statMovies') }}</span>
      </div>
      <div>
        <b>{{ heroStats.watched }}</b>
        <span>{{ t('mv.hero.statWatched') }}</span>
      </div>
      <div>
        <b>{{ heroStats.marks }}</b>
        <span>{{ t('mv.hero.statMarks') }}</span>
      </div>
      <div>
        <b>{{ heroStats.average }}</b>
        <span>{{ t('mv.hero.statAvg') }}</span>
      </div>
    </div>
  </header>

  <!-- 类型 Tab：没有「全部」，页面始终聚焦一个具体类型 -->
  <div class="mv-kind-tabs">
    <UiSegmentedControl
      v-model="kindModel"
      :options="kindOptions"
      :aria-label="t('mv.filters.kind')"
    />
  </div>

  <div class="mv-toolbar">
    <UiButton
      variant="secondary"
      class="mv-search-trigger"
      data-filter-trigger
      @click="emit('filter')"
    >
      <UiIcon name="search" :size="14" />
      <span class="mv-search-trigger-text">
        {{ searchInput || t('mv.filters.search') }}
      </span>
      <span v-if="activeFilterCount > 0" class="mv-filter-count">{{ activeFilterCount }}</span>
    </UiButton>
    <span class="mv-spacer" />
    <UiButton variant="secondary" @click="emit('manage')">
      {{ t('mv.marks.manage') }}
    </UiButton>
    <UiTooltip :label="t('mv.create.shortcutHint')" describedby>
      <UiButton variant="primary" aria-keyshortcuts="n" @click="emit('create')">
        ＋ {{ createLabel }}
      </UiButton>
    </UiTooltip>
    <ShortcutsHelp />
  </div>
</template>
