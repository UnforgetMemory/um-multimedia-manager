<script setup lang="ts">
import { UiCard, UiCardHeader, UiCardContent } from '@umm/web-ui';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AnalyticsRecord, AnalyticsAdultItem } from '@/feature/analytics/dashboard-data';
import { PLATFORM_HUES } from '@/feature/composables/use-platform-meta';
import { dateKey } from '@/libraries/utils';
import { platformColor } from './bar-colors';

const { t } = useI18n();
const props = defineProps<{
  records: AnalyticsRecord[];
  adultAvItems: AnalyticsAdultItem[];
}>();

interface DailyItem {
  source: string;
  label: string;
  count: number;
}
interface DailyStat {
  date: string;
  dateStr: string;
  weekdayShort: string;
  total: number;
  items: DailyItem[];
  isToday: boolean;
}

const weekdayShortNames = computed(() => [
  t('weekday.sun'),
  t('weekday.mon'),
  t('weekday.tue'),
  t('weekday.wed'),
  t('weekday.thu'),
  t('weekday.fri'),
  t('weekday.sat'),
]);

const weeklyStats = computed(() => {
  const now = new Date();
  const dayMs = 86400000;
  const days: DailyStat[] = [];

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * dayMs);
    const dateStr = `${d.getMonth() + 1}/${d.getDate()}`;
    const key = dateKey(d);
    const isToday = i === 0;

    const sourceCounts: Record<string, number> = {};
    for (const r of props.records) {
      if (!r.updatedAt) continue;
      const rd = new Date(r.updatedAt);
      const rKey = dateKey(rd);
      if (rKey !== key) continue;
      const provider: string = r.provider || r.storeName?.replace('_records', '') || 'unknown';
      sourceCounts[provider] = (sourceCounts[provider] || 0) + 1;
    }
    // Include adult AV items (javdb, sehuatang) in daily counts
    for (const item of props.adultAvItems) {
      if (!item.updatedAt) continue;
      const rd = new Date(item.updatedAt);
      const rKey = dateKey(rd);
      if (rKey !== key) continue;
      sourceCounts[item.source] = (sourceCounts[item.source] || 0) + 1;
    }

    const total = Object.values(sourceCounts).reduce((a, b) => a + b, 0);
    const items = Object.entries(sourceCounts)
      .map(([source, count]) => ({ source, label: t('platform.' + source, source), count }))
      .sort((a, b) => b.count - a.count);

    days.push({
      date: key,
      dateStr,
      weekdayShort: weekdayShortNames.value[d.getDay()] ?? '',
      total,
      items,
      isToday,
    });
  }

  return { days };
});

/**
 * 每日详情展示顺序：今天在最前（倒序）。
 * weeklyStats.days 保持周初到今天，详情列表在渲染前反转。
 */
const detailDays = computed(() => [...weeklyStats.value.days].reverse());
</script>

<template vapor>
  <!-- Daily Detail List -->
  <UiCard>
    <UiCardHeader>
      <h3 class="text-ui-title font-semibold text-ink">
        {{ t('stats.dailyDetail') }}
      </h3>
    </UiCardHeader>
    <UiCardContent>
      <div class="flex flex-col gap-3">
        <div
          v-for="day in detailDays"
          :key="day.date"
          data-weekly-detail
          :data-day="day.date"
          class="rounded-xl border transition-all"
          :class="
            day.isToday
              ? 'shadow-sm border-brand/30 bg-brand-soft/30'
              : 'border-border hover:border-muted hover:shadow-sm'
          "
          :style="{ padding: 'var(--umm-card-padding)' }"
        >
          <!-- Day header row -->
          <div class="flex items-center justify-between mb-3">
            <div class="flex items-center gap-3">
              <!-- Day badge — horizontal layout, ink hierarchy: weekday
                 solid (primary), date subdued via opacity of SAME ink -->
              <div
                class="h-10 px-3 rounded-lg flex items-center gap-1.5"
                :style="{
                  backgroundColor: day.isToday ? 'var(--primary)' : 'var(--muted)',
                  color: day.isToday ? 'var(--primary-foreground)' : 'var(--accent-foreground)',
                }"
              >
                <span class="text-ui-body font-bold leading-none">{{ day.weekdayShort }}</span>
                <span class="text-ui-caption leading-none" :style="{ opacity: 0.85 }">{{
                  day.dateStr
                }}</span>
              </div>
            </div>
            <div class="flex items-center" :style="{ gap: 'var(--umm-spacing-2)' }">
              <span
                v-if="day.isToday"
                class="text-ui-small font-semibold px-2 py-0.5 rounded-full bg-brand-soft text-brand"
                >{{ t('common.today') }}</span
              >
              <div class="text-ui-title font-bold tabular-nums text-ink">
                {{ day.total }}
              </div>
            </div>
          </div>

          <!-- Source breakdown with mini progress bars -->
          <div v-if="day.items.length > 0" class="flex flex-col gap-2 umm-stagger">
            <div
              v-for="(item, i) in day.items"
              :key="i"
              class="flex items-center"
              :style="{ gap: 'var(--umm-spacing-2)' }"
            >
              <span class="text-ui-small text-muted shrink-0" :style="{ width: '80px' }">{{
                item.label
              }}</span>
              <div class="flex-1 h-2 rounded-full bg-fill-muted overflow-hidden">
                <div
                  class="h-full rounded-full transition-all duration-500"
                  :style="{
                    width: `${(item.count / day.total) * 100}%`,
                    backgroundColor: platformColor(PLATFORM_HUES[item.source] || 0, 'bar'),
                  }"
                />
              </div>
              <span
                class="text-ui-small font-semibold tabular-nums text-ink shrink-0"
                :style="{ width: '32px', textAlign: 'right' }"
                >{{ item.count }}</span
              >
            </div>
          </div>
          <div v-else class="py-2 text-center text-ui-caption text-muted">
            {{ t('common.noRecords') }}
          </div>
        </div>
      </div>
    </UiCardContent>
  </UiCard>
</template>
