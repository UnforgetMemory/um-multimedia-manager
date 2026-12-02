<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useAppStore } from '@/store/app';
import { useStats, type RecordWithType } from '@/feature/composables/use-stats';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import StatCard from '@/libraries/ui/stat-card/StatCard.vue';
import { UiAlert, UiButton, UiCard, UiCardContent, UiSeparator, UiSkeleton } from '@umm/web-ui';
import {
  DASHBOARD_PHASE_MESSAGE_KEY,
  phaseHasRetry,
  resolveDashboardPhase,
} from '../dashboard-phase';
import {
  Settings,
  Film,
  Tv,
  Music,
  Book,
  Gamepad2,
  ShieldAlert,
  ArrowUpRight,
  Play,
} from '@/libraries/ui/icons';

const { t } = useI18n();
const appStore = useAppStore();
const { dataReady, appVersion, error } = storeToRefs(appStore);
const { stats } = useStats(
  () => appStore.records as RecordWithType[],
  () => appStore.adultAvItems,
);

/**
 * 界面阶段（ADR-069）：失败 → error、未取到 → loading、总数 0 → empty、其余 ready。
 * 判定逻辑在 `../dashboard-phase.ts`（纯函数，单测逐条钉死）；这里只做投影。
 */
const phase = computed(() =>
  resolveDashboardPhase({
    error: error.value,
    dataReady: dataReady.value,
    total: stats.value.total,
  }),
);
/** 骨架屏只在 loading 阶段出现：失败时再转骨架就是「谎报」。 */
const showSkeleton = computed(() => phase.value === 'loading');
const bannerMessageKey = computed(() =>
  phase.value === 'ready' || phase.value === 'loading'
    ? null
    : DASHBOARD_PHASE_MESSAGE_KEY[phase.value],
);
const canRetry = computed(() => phaseHasRetry(phase.value));

function retry() {
  void appStore.loadData();
}

function openOptionsPage() {
  window.open(chrome.runtime.getURL('options.html'), '_blank');
}

onMounted(async () => {
  appStore.loadData();

  // Bilibili injection now handled by standalone content script in bilibili-test.js
});
</script>

<template vapor>
  <div class="flex flex-col h-full">
    <div class="flex items-center justify-between px-5 pt-2 pb-2">
      <h1 class="m-0 flex items-center gap-2.5">
        <span
          class="flex size-7 items-center justify-center rounded-control bg-brand-solid font-display text-ui-body font-semibold text-brand-solid-ink"
          aria-hidden="true"
          >U</span
        >
        <span class="font-display text-ui-title font-semibold text-ink">{{ t('app.brand') }}</span>
      </h1>
      <span class="text-ui-caption text-muted">v{{ appVersion }}</span>
    </div>

    <UiSeparator />

    <!--
      `min-h-0` 不能省：flex 子项默认 `min-height:auto`，不加的话滚动区会撑到内容高度，
      把固定底栏的 CTA 顶出 400px 画布（ADR-087：内容高于画布时必须内部滚动，出口常驻）。
    -->
    <div class="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-1">
      <!--
        取数失败如实上报（ADR-069）：不再让骨架屏无限转，也不把失败显示成 0。
        文案与「重试」入口都来自阶段判定，空态则只提示暂无数据（重试对空态没有意义）。
      -->
      <UiAlert v-if="bannerMessageKey" :tone="phase === 'error' ? 'error' : 'info'" class="mb-1">
        <span class="mr-3">{{ t(bannerMessageKey) }}</span>
        <UiButton v-if="canRetry" size="sm" variant="secondary" @click="retry">
          {{ t('common.retry') }}
        </UiButton>
      </UiAlert>

      <!--
        A failed load clears the store's records; rendering them would read as "0 records",
        which is the false-empty signal ADR-069 exists to prevent.
      -->
      <template v-if="phase !== 'error'">
        <div class="grid min-w-0 grid-cols-4 gap-1 mb-1">
          <StatCard
            :icon="Film"
            :label="t('stats.movie')"
            :value="stats.movie"
            :loading="showSkeleton"
            accent="brand"
          />
          <StatCard
            :icon="Tv"
            :label="t('stats.tv')"
            :value="stats.tv"
            :loading="showSkeleton"
            accent="violet"
          />
          <StatCard
            :icon="Music"
            :label="t('stats.music')"
            :value="stats.music"
            :loading="showSkeleton"
            accent="rose"
          />
          <StatCard
            :icon="Book"
            :label="t('stats.book')"
            :value="stats.book"
            :loading="showSkeleton"
            accent="amber"
          />
          <StatCard
            :icon="Gamepad2"
            :label="t('stats.game')"
            :value="stats.game"
            :loading="showSkeleton"
            accent="teal"
          />
          <StatCard
            :icon="ShieldAlert"
            :label="t('stats.jav')"
            :value="stats.jav"
            :loading="showSkeleton"
            accent="red"
          />
          <StatCard
            :icon="Play"
            :label="t('stats.bilibili')"
            :value="stats.bilibili"
            :loading="showSkeleton"
            accent="blue"
          />
          <StatCard
            :icon="Play"
            :label="t('stats.youtube')"
            :value="stats.youtube"
            :loading="showSkeleton"
            accent="green"
          />
        </div>

        <UiCard class="mb-1 overflow-hidden">
          <UiCardContent class="flex items-center justify-between py-1 px-5">
            <span class="text-ui-small text-muted">{{ t('stats.total') }}</span>
            <span class="text-ui-display font-bold tracking-tight text-ink truncate tabular-nums">
              <UiSkeleton v-if="showSkeleton" class="ml-auto" width="5rem" height="2rem" />
              <template v-else>{{ stats.total.toLocaleString() }}</template>
            </span>
          </UiCardContent>
        </UiCard>
      </template>
    </div>

    <!--
      CTA 固定在底栏（不在滚动区内）：popup 高度可能只有 ~400px，
      放在滚动区末尾会掉到折叠线以下——「管理面板」是最主要的出口，必须始终可点。
    -->
    <div class="shrink-0 border-t border-line/60 bg-page/95 px-5 pb-3 pt-2 backdrop-blur-sm">
      <UiButton block variant="primary" size="sm" @click="openOptionsPage">
        <span class="inline-flex items-center gap-2">
          <Settings class="size-4" aria-hidden="true" />
          {{ t('nav.managementPanel') }}
          <ArrowUpRight class="size-3.5 opacity-60" aria-hidden="true" />
        </span>
      </UiButton>
    </div>
  </div>
</template>
