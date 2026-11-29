<script setup lang="ts">
import { UiCard, UiCardHeader, UiCardContent, UiEmptyState } from '@umm/web-ui';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AnalyticsRecord, AnalyticsAdultItem } from '@/feature/analytics/dashboard-data';
import HeatmapCalendar from '@/feature/HeatmapCalendar.vue';
import { computeYearlyStats } from '@umm/domain/record/statistics';

const { t } = useI18n();
const props = defineProps<{
  records: AnalyticsRecord[];
  adultAvItems: AnalyticsAdultItem[];
}>();

/**
 * Yearly totals — domain-pure aggregation (continuous range, gap years = 0),
 * starting at LAST year, newest → oldest. Timestamps merge records +
 * adultAvItems to match the heatmap's counting surface.
 */
const yearlyStats = computed(() => {
  const timestamps = [
    ...props.records.map((r) => r.updatedAt),
    ...props.adultAvItems.map((i) => i.updatedAt),
  ];
  const { rows } = computeYearlyStats(timestamps);
  return rows.map((row) => ({
    year: row.year,
    count: row.count,
    pct: row.pct,
    delta: row.delta,
  }));
});
</script>

<template vapor>
  <!-- Calendar Heatmap -->
  <HeatmapCalendar :records="props.records" :adultAvItems="props.adultAvItems" />

  <!-- Yearly stats — from last year back to the earliest year -->
  <UiCard>
    <UiCardHeader>
      <h3 class="text-ui-title font-semibold text-ink">{{ t('stats.yearly') }}</h3>
    </UiCardHeader>
    <UiCardContent>
      <div v-if="yearlyStats.length" class="flex flex-col gap-3 umm-stagger">
        <div v-for="row in yearlyStats" :key="row.year" class="flex items-center gap-3">
          <span class="text-ui-body-sm font-bold tabular-nums text-ink" style="width: 52px">{{
            row.year
          }}</span>
          <div class="flex-1 h-2.5 rounded-full bg-fill-muted overflow-hidden">
            <div
              class="h-full rounded-full"
              :style="{
                width: row.pct + '%',
                background: 'var(--primary)',
              }"
            />
          </div>
          <span
            class="text-ui-body-sm font-bold tabular-nums text-ink"
            style="width: 64px; text-align: right"
            >{{ row.count.toLocaleString() }}</span
          >
          <span
            class="text-ui-small font-semibold tabular-nums"
            :style="{
              width: '76px',
              textAlign: 'right',
              color: row.delta >= 0 ? 'var(--success-text)' : 'var(--error-text)',
            }"
          >
            {{ row.delta >= 0 ? '▲' : '▼' }} {{ Math.abs(row.delta).toLocaleString() }}
          </span>
        </div>
      </div>
      <UiEmptyState v-else compact :title="t('common.noRecords')" />
    </UiCardContent>
  </UiCard>
</template>
