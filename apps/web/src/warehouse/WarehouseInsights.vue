<script setup lang="ts">
/**
 * 数据仓库深度分析面板（ADR-124）：评分/年份/题材分布 + 高分榜。
 *
 * 从 WarehouseView 抽出（新增面板后触达 600 行尺寸门禁）：本组件只做聚合结果的
 * 呈现，数据由父级一次 overview 请求传入；高分榜点击只发 open-media，不直接操作路由。
 */
import { computed } from 'vue';
import type { WarehouseOverview } from '@umm/contracts/api-warehouse';
import { UiButton, UiEmptyState } from '@umm/web-ui';
import { useI18n } from '../i18n';
import { safeRecordUrl } from '../url-safety';
import { genreDistribution, ratingDistribution, yearDistribution } from './presentation';

const props = defineProps<{ overview: WarehouseOverview }>();
const emit = defineEmits<{
  'open-media': [id: string];
  'filter-year': [year: number];
  'filter-rating': [minRating: number];
  'filter-genre': [genre: string];
}>();

const { t } = useI18n();
const ratings = computed(() => ratingDistribution(props.overview));
const years = computed(() => yearDistribution(props.overview));
const genres = computed(() => genreDistribution(props.overview));
const topRated = computed(() =>
  props.overview.topRated.map((item) => ({ ...item, poster: safeRecordUrl(item.posterUrl) })),
);
</script>

<template>
  <section class="wh-panel" aria-labelledby="wh-ratings-heading">
    <h3 id="wh-ratings-heading" class="wh-section-title">
      {{ t('warehouse.ratings.heading') }}
    </h3>
    <p class="wh-section-hint">{{ t('warehouse.ratings.hint') }}</p>
    <UiEmptyState
      v-if="overview.totalMedia === 0"
      compact
      :title="t('warehouse.ratings.emptyTitle')"
      :hint="t('warehouse.ratings.emptyHint')"
    />
    <ul v-else class="wh-bars">
      <li v-for="row in ratings" :key="row.key" class="wh-bar-row">
        <UiButton
          v-if="Number(row.key) > 0"
          variant="ghost"
          type="button"
          class="wh-bar-row-button"
          :title="t('warehouse.distribution.filterRating', { score: row.label })"
          @click="emit('filter-rating', Number(row.key))"
        >
          <span class="wh-bar-head">
            <span class="wh-bar-label">{{
              t('warehouse.ratings.score', { score: row.label })
            }}</span>
            <span class="wh-bar-value">
              {{ t('warehouse.distribution.value', { count: row.count, percent: row.percent }) }}
            </span>
          </span>
          <span class="wh-bar-track" aria-hidden="true">
            <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
          </span>
        </UiButton>
        <template v-else>
          <div class="wh-bar-head">
            <span class="wh-bar-label">{{
              t('warehouse.ratings.score', { score: row.label })
            }}</span>
            <span class="wh-bar-value">
              {{ t('warehouse.distribution.value', { count: row.count, percent: row.percent }) }}
            </span>
          </div>
          <span class="wh-bar-track" aria-hidden="true">
            <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
          </span>
        </template>
      </li>
    </ul>
  </section>

  <section class="wh-panel" aria-labelledby="wh-years-heading">
    <h3 id="wh-years-heading" class="wh-section-title">
      {{ t('warehouse.years.heading') }}
    </h3>
    <p class="wh-section-hint">{{ t('warehouse.years.hint') }}</p>
    <UiEmptyState
      v-if="years.length === 0"
      compact
      :title="t('warehouse.years.emptyTitle')"
      :hint="t('warehouse.years.emptyHint')"
    />
    <ul v-else class="wh-bars">
      <li v-for="row in years" :key="row.key" class="wh-bar-row">
        <UiButton
          type="button"
          variant="ghost"
          class="wh-bar-row-button"
          :title="t('warehouse.distribution.filterYear', { year: row.label })"
          @click="emit('filter-year', Number(row.key))"
        >
          <span class="wh-bar-head">
            <span class="wh-bar-label">{{ row.label }}</span>
            <span class="wh-bar-value">
              {{ t('warehouse.distribution.value', { count: row.count, percent: row.percent }) }}
            </span>
          </span>
          <span class="wh-bar-track" aria-hidden="true">
            <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
          </span>
        </UiButton>
      </li>
    </ul>
  </section>

  <section class="wh-panel" aria-labelledby="wh-genres-heading">
    <h3 id="wh-genres-heading" class="wh-section-title">
      {{ t('warehouse.genres.heading') }}
    </h3>
    <p class="wh-section-hint">{{ t('warehouse.genres.hint') }}</p>
    <UiEmptyState
      v-if="genres.length === 0"
      compact
      :title="t('warehouse.genres.emptyTitle')"
      :hint="t('warehouse.genres.emptyHint')"
    />
    <ul v-else class="wh-bars">
      <li v-for="row in genres" :key="row.key" class="wh-bar-row">
        <UiButton
          type="button"
          variant="ghost"
          class="wh-bar-row-button"
          :title="t('warehouse.distribution.filterGenre', { genre: row.label ?? row.key })"
          @click="emit('filter-genre', row.label ?? row.key)"
        >
          <span class="wh-bar-head">
            <span class="wh-bar-label">{{ row.label }}</span>
            <span class="wh-bar-value">
              {{ t('warehouse.distribution.value', { count: row.count, percent: row.percent }) }}
            </span>
          </span>
          <span class="wh-bar-track" aria-hidden="true">
            <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
          </span>
        </UiButton>
      </li>
    </ul>
  </section>

  <section class="wh-panel wh-top" aria-labelledby="wh-top-heading">
    <h3 id="wh-top-heading" class="wh-section-title">
      {{ t('warehouse.topRated.heading') }}
    </h3>
    <p class="wh-section-hint">{{ t('warehouse.topRated.hint') }}</p>
    <UiEmptyState
      v-if="topRated.length === 0"
      compact
      :title="t('warehouse.topRated.emptyTitle')"
      :hint="t('warehouse.topRated.emptyHint')"
    />
    <ul v-else class="wh-top-list">
      <li v-for="item in topRated" :key="item.id">
        <button type="button" class="wh-top-item" @click="emit('open-media', item.id)">
          <img
            v-if="item.poster"
            class="wh-top-poster"
            :src="item.poster"
            alt=""
            loading="lazy"
            decoding="async"
            referrerpolicy="no-referrer"
          />
          <span class="wh-top-body">
            <span class="wh-top-title">{{ item.title }}</span>
            <span class="wh-top-meta">
              {{ item.year ?? '—' }} · {{ t('warehouse.search.rating', { rating: item.rating }) }}
            </span>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>
