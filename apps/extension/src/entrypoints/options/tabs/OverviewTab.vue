<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAppStore } from '@/store/app';

import { RefreshCw } from '@/libraries/ui/icons';
import {
  UiAlert,
  UiButton,
  UiCard,
  UiCardContent,
  UiCardHeader,
  UiSelect,
  UiSkeleton,
} from '@umm/web-ui';
import { computeDashboardData, formatPercent } from '@/feature/analytics/dashboard-data';
import type { RecordWithType } from '@/feature/composables/use-stats';
import MetricStat from '@/feature/analytics/MetricStat.vue';
import DashboardCard from '@/feature/analytics/DashboardCard.vue';
import AreaTrendChart from '@/feature/analytics/charts/AreaTrendChart.vue';
import DonutChart from '@/feature/analytics/charts/DonutChart.vue';
import BarChart from '@/feature/analytics/charts/BarChart.vue';
import OverviewStatsPanel from './overview/OverviewStatsPanel.vue';
import WeeklyPanel from './overview/WeeklyPanel.vue';
import PlatformPanel from './overview/PlatformPanel.vue';

const { t, te } = useI18n();
const appStore = useAppStore();

/** 时间基准：进入页面刷新一次；趋势/活跃天数以该时刻为准。 */
const now = ref(new Date());
const selectedPlatform = ref('');
const selectedType = ref('');

function selectType(key: string): void {
  selectedType.value = selectedType.value === key ? '' : key;
}

function selectPlatformType(selection: { provider: string; type: string }): void {
  const isActive =
    selectedPlatform.value === selection.provider && selectedType.value === selection.type;
  selectedPlatform.value = isActive ? '' : selection.provider;
  selectedType.value = isActive ? '' : selection.type;
}

const allRecords = computed(() => appStore.records as RecordWithType[]);

const filteredRecords = computed(() =>
  allRecords.value.filter((record) => {
    const platform = record.provider || record.storeName?.replace(/_records$/, '') || 'unknown';
    const type = record.type || 'other';
    return (
      (!selectedPlatform.value || selectedPlatform.value === platform) &&
      (!selectedType.value || selectedType.value === type)
    );
  }),
);

const filteredAdultAvItems = computed(() =>
  appStore.adultAvItems.filter(
    (item) =>
      (!selectedPlatform.value || selectedPlatform.value === item.source) &&
      (!selectedType.value || selectedType.value === 'jav'),
  ),
);

const filterOptions = computed(() => {
  const records = allRecords.value;
  const adults = appStore.adultAvItems;
  const platforms = new Set<string>();
  const types = new Set<string>();
  for (const record of records) {
    platforms.add(record.provider || record.storeName?.replace(/_records$/, '') || 'unknown');
    types.add(record.type || 'other');
  }
  for (const item of adults) {
    platforms.add(item.source);
    types.add('jav');
  }
  return {
    platforms: [...platforms].sort(),
    types: [...types].sort(),
  };
});

const platformOptions = computed(() => [
  {
    value: '',
    label: `${t('tab.platformDistribution')} · ${t('common.all')}`,
  },
  ...filterOptions.value.platforms.map((platform) => ({
    value: platform,
    label: t(`platform.${platform}`, platform) as string,
  })),
]);

const typeOptions = computed(() => [
  {
    value: '',
    label: `${t('stats.mediaTypeDistribution')} · ${t('common.all')}`,
  },
  ...filterOptions.value.types.map((type) => ({ value: type, label: typeLabel(type) })),
]);

const dashboard = computed(() =>
  computeDashboardData({
    records: filteredRecords.value,
    adultAvItems: filteredAdultAvItems.value,
    now: now.value,
  }),
);

const kpis = computed<Array<{ id: string; label: string; value: string; suffix?: string }>>(() => {
  const k = dashboard.value.kpis;
  return [
    { id: 'total', label: t('stats.total') as string, value: String(k.total) },
    {
      id: 'avg-rating',
      label: t('stats.kpiAvgRating') as string,
      value: k.rated > 0 ? k.avgRating.toFixed(1) : '—',
    },
    {
      id: 'completion',
      label: t('stats.kpiCompletion') as string,
      value: formatPercent(k.completionRate).slice(0, -1),
      suffix: '%',
    },
    {
      id: 'streak',
      label: t('stats.kpiStreak') as string,
      value: String(k.streak),
    },
  ];
});

const dailyComparison = computed(() => {
  const points = dashboard.value.trend30;
  const today = points[points.length - 1]?.count ?? 0;
  const yesterday = points[points.length - 2]?.count ?? 0;
  return { today, yesterday, delta: today - yesterday };
});

/** 环形图圆心：给「最大占比」而不是重复 KPI 里的总量（用户反馈：冗余读数）。 */
function topShare(
  segments: Array<{ key: string; count: number }>,
  labelOf: (key: string) => string,
) {
  const totalCount = segments.reduce((sum, segment) => sum + segment.count, 0);
  const top = segments.reduce<{ key: string; count: number } | null>(
    (best, segment) => (best && best.count >= segment.count ? best : segment),
    null,
  );
  if (!top || totalCount === 0) return { value: '—', label: '' };
  return {
    value: formatPercent(top.count / totalCount),
    label: labelOf(top.key),
  };
}

const STATUS_COLORS: Record<string, string> = {
  watched: 'var(--ui-success)',
  doing: 'var(--ui-st-doing)',
  wish: 'var(--ui-st-wish)',
  none: 'var(--ui-muted)',
};
const TYPE_HUES: Record<string, number> = {
  movie: 25,
  tv: 142,
  music: 340,
  book: 45,
  game: 271,
  jav: 0,
  video: 210,
  other: 0,
};
const WEEKDAY_KEYS = [
  'weekday.sun',
  'weekday.mon',
  'weekday.tue',
  'weekday.wed',
  'weekday.thu',
  'weekday.fri',
  'weekday.sat',
];

/**
 * 色相 + 主题亮度令牌（`--umm-bar-platform-l` 浅/深各一套）：
 * 颜色字符串放进 CSS 后由 var 在绘制时解析，切换主题无需重算 computed。
 */
function hueColor(hue: number): string {
  return `hsl(${hue} 55% var(--umm-bar-platform-l, 45%))`;
}

function typeColor(key: string, index: number): string {
  return hueColor(TYPE_HUES[key] ?? (index * 47) % 360);
}

function statusLabel(key: string): string {
  if (key === 'watched') return t('common.watched') as string;
  if (key === 'doing') return t('common.doing') as string;
  if (key === 'wish') return t('common.wish') as string;
  return t('stats.statusNone') as string;
}

function typeLabel(key: string): string {
  const path = `stats.${key}`;
  return te(path) ? (t(path) as string) : key;
}

const statusSegments = computed(() =>
  dashboard.value.status.map((segment) => ({
    key: segment.key,
    label: statusLabel(segment.key),
    count: segment.count,
    color: STATUS_COLORS[segment.key] ?? 'var(--ui-muted)',
  })),
);

const typeSegments = computed(() =>
  dashboard.value.types.map((segment, index) => ({
    key: segment.key,
    label: typeLabel(segment.key),
    count: segment.count,
    color: typeColor(segment.key, index),
  })),
);

const statusTop = computed(() => topShare(dashboard.value.status, statusLabel));
const typeTop = computed(() => topShare(dashboard.value.types, typeLabel));

const ratingItems = computed(() =>
  dashboard.value.ratings.map((bucket) => ({ label: String(bucket.rating), count: bucket.count })),
);

const weekdayItems = computed(() =>
  dashboard.value.weekdays.map((bucket) => ({
    label: t(WEEKDAY_KEYS[bucket.index] ?? 'weekday.sun') as string,
    count: bucket.count,
  })),
);

let midnightTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleMidnightRefresh(): void {
  clearTimeout(midnightTimer);
  const current = new Date();
  const nextMidnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
  midnightTimer = setTimeout(
    () => {
      void refreshDashboard();
    },
    nextMidnight.getTime() - current.getTime() + 1000,
  );
}

function refreshDashboard(): Promise<void> {
  now.value = new Date();
  scheduleMidnightRefresh();
  return appStore.loadData();
}

async function refreshOnVisibility(): Promise<void> {
  if (document.visibilityState !== 'visible') return;
  await refreshDashboard();
}

onMounted(() => {
  document.addEventListener('visibilitychange', refreshOnVisibility);
  void refreshDashboard();
});

onBeforeUnmount(() => {
  clearTimeout(midnightTimer);
  document.removeEventListener('visibilitychange', refreshOnVisibility);
});
</script>

<template vapor>
  <div data-analytics-dashboard class="flex flex-col gap-4">
    <!-- Skeleton -->
    <div v-if="!appStore.dataReady && !appStore.error" class="flex flex-col gap-4">
      <div class="grid grid-cols-2 gap-3 md:grid-cols-4 6xl:gap-5">
        <UiCard v-for="i in 4" :key="i" class="h-24 p-4">
          <UiSkeleton :lines="2" />
        </UiCard>
      </div>
      <div class="grid gap-4 xl:grid-cols-4 6xl:gap-6">
        <UiCard class="h-80 p-5 sm:col-span-2">
          <UiSkeleton :lines="6" height="1.75rem" />
        </UiCard>
        <UiCard class="h-80 p-5">
          <UiSkeleton :lines="4" height="1.5rem" />
        </UiCard>
        <UiCard class="h-80 p-5">
          <UiSkeleton :lines="4" height="1.5rem" />
        </UiCard>
      </div>
    </div>

    <!-- Error -->
    <div v-else-if="appStore.error" class="py-12 text-center">
      <UiAlert tone="error" class="mb-4">
        <div class="font-semibold">{{ t('common.loadFailed') }}</div>
        <div class="text-ui-small break-words">{{ appStore.error }}</div>
      </UiAlert>
      <UiButton variant="secondary" @click="refreshDashboard">
        <RefreshCw class="size-4" aria-hidden="true" />
        {{ t('common.retry') }}
      </UiButton>
    </div>

    <!-- Dashboard -->
    <template v-else>
      <div class="flex items-center justify-between gap-2">
        <h2 class="m-0 text-ui-title font-semibold text-ink">{{ t('stats.dashboard') }}</h2>
        <UiButton
          variant="ghost"
          size="sm"
          :aria-label="t('common.refresh')"
          :disabled="appStore.loading"
          @click="refreshDashboard"
        >
          <RefreshCw :class="['size-4', appStore.loading && 'animate-spin']" aria-hidden="true" />
        </UiButton>
      </div>

      <div class="flex flex-wrap gap-2">
        <UiSelect
          v-model="selectedPlatform"
          class="!w-auto"
          shape="pill"
          :options="platformOptions"
          :aria-label="t('tab.platformDistribution')"
        />
        <UiSelect
          v-model="selectedType"
          class="!w-auto"
          shape="pill"
          :options="typeOptions"
          :aria-label="t('stats.mediaTypeDistribution')"
        />
      </div>

      <!-- KPI -->
      <section
        class="grid grid-cols-2 gap-3 md:grid-cols-4 6xl:gap-5"
        :aria-label="t('stats.dashboard')"
      >
        <MetricStat
          v-for="kpi in kpis"
          :key="kpi.id"
          :label="kpi.label"
          :value="kpi.value"
          :suffix="kpi.suffix"
        />
      </section>

      <!-- 趋势 + 构成 + 分布（宽屏 4 列铺满） -->
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 6xl:gap-6">
        <DashboardCard :interactive="false" class="sm:col-span-2">
          <UiCardHeader class="p-5 pb-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="m-0 text-ui-title font-semibold text-ink">
                {{ t('stats.trend30') }}
              </h3>
              <div
                data-daily-comparison
                class="flex flex-wrap items-center gap-x-4 text-ui-caption"
              >
                <span class="inline-flex items-center gap-1">
                  <span class="text-muted">{{ t('common.today') }}</span>
                  <span data-day-count="today" class="font-semibold text-ink tabular-nums">
                    {{ dailyComparison.today }}
                  </span>
                </span>
                <span class="inline-flex items-center gap-1">
                  <span class="text-muted">{{ t('common.yesterday') }}</span>
                  <span data-day-count="yesterday" class="font-semibold text-ink tabular-nums">
                    {{ dailyComparison.yesterday }}
                  </span>
                </span>
                <span
                  v-if="dailyComparison.delta !== 0"
                  data-day-delta
                  class="rounded-full px-2 py-0.5 font-semibold tabular-nums"
                  :class="
                    dailyComparison.delta > 0
                      ? 'bg-success-soft text-success-ink'
                      : 'bg-danger-soft text-danger-ink'
                  "
                >
                  <span class="sr-only">
                    {{ t('stats.dayDeltaAria', { n: dailyComparison.delta }) }}
                  </span>
                  <span aria-hidden="true">
                    {{ dailyComparison.delta > 0 ? '+' : '' }}{{ dailyComparison.delta }}
                  </span>
                </span>
              </div>
            </div>
          </UiCardHeader>
          <UiCardContent class="flex flex-1 flex-col p-5 pt-0">
            <AreaTrendChart
              :points="dashboard.trend30"
              :ariaLabel="t('stats.trend30')"
              class="flex-1"
            />
          </UiCardContent>
        </DashboardCard>

        <DashboardCard :interactive="false">
          <UiCardHeader class="p-5 pb-2">
            <h3 class="m-0 flex items-center gap-2 text-ui-title font-semibold text-ink">
              {{ t('stats.statusDistribution') }}
            </h3>
          </UiCardHeader>
          <UiCardContent class="flex flex-1 flex-col p-5 pt-0">
            <DonutChart
              :segments="statusSegments"
              :center-value="statusTop.value"
              :center-label="statusTop.label"
              :center-hint="t('stats.topShareHint')"
              :ariaLabel="t('stats.statusDistribution')"
              class="flex-1"
            />
          </UiCardContent>
        </DashboardCard>

        <DashboardCard :interactive="false">
          <UiCardHeader class="p-5 pb-2">
            <h3 class="m-0 flex items-center gap-2 text-ui-title font-semibold text-ink">
              {{ t('stats.mediaTypeDistribution') }}
            </h3>
          </UiCardHeader>
          <UiCardContent class="flex flex-1 flex-col p-5 pt-0">
            <DonutChart
              :segments="typeSegments"
              :center-value="typeTop.value"
              :center-label="typeTop.label"
              :center-hint="t('stats.topShareHint')"
              :ariaLabel="t('stats.mediaTypeDistribution')"
              :selected-key="selectedType"
              selectable
              class="flex-1"
              @select="selectType"
            />
          </UiCardContent>
        </DashboardCard>

        <DashboardCard :interactive="false" class="sm:col-span-2 xl:col-span-2">
          <UiCardHeader class="p-5 pb-2">
            <h3 class="m-0 flex items-center gap-2 text-ui-title font-semibold text-ink">
              {{ t('stats.ratingDistribution') }}
            </h3>
          </UiCardHeader>
          <UiCardContent class="flex flex-1 flex-col p-5 pt-0">
            <BarChart
              :items="ratingItems"
              :ariaLabel="t('stats.ratingDistribution')"
              class="flex-1"
            />
          </UiCardContent>
        </DashboardCard>

        <DashboardCard :interactive="false" class="sm:col-span-2 xl:col-span-2">
          <UiCardHeader class="p-5 pb-2">
            <h3 class="m-0 flex items-center gap-2 text-ui-title font-semibold text-ink">
              {{ t('stats.weekdayDistribution') }}
            </h3>
          </UiCardHeader>
          <UiCardContent class="flex flex-1 flex-col p-5 pt-0">
            <BarChart
              :items="weekdayItems"
              :ariaLabel="t('stats.weekdayDistribution')"
              color="var(--ui-success)"
              class="flex-1"
            />
          </UiCardContent>
        </DashboardCard>
      </div>

      <!-- 类型卡 + 热力图 + 年度统计 -->
      <OverviewStatsPanel :records="filteredRecords" :adult-av-items="filteredAdultAvItems" />
      <PlatformPanel
        :records="allRecords"
        :adult-av-items="appStore.adultAvItems"
        :selected-platform="selectedPlatform"
        :selected-type="selectedType"
        @select="selectPlatformType"
      />
      <WeeklyPanel :records="filteredRecords" :adult-av-items="filteredAdultAvItems" />
    </template>
  </div>
</template>
