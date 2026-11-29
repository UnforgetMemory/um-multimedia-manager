<script setup lang="ts">
import { onMounted } from 'vue';
import { useAppStore } from '@/store/app';
import { useStats, type RecordWithType } from '@/feature/composables/use-stats';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import StatCard from '@/libraries/ui/stat-card/StatCard.vue';
import { UiButton, UiCard, UiCardContent, UiSeparator, UiSkeleton } from '@umm/web-ui';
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
const { dataReady, appVersion } = storeToRefs(appStore);
const { stats } = useStats(
  () => appStore.records as RecordWithType[],
  () => appStore.adultAvItems,
);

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
          class="flex size-7 items-center justify-center rounded-[8px] bg-brand-solid font-display text-ui-body font-semibold text-brand-solid-ink"
          aria-hidden="true"
          >U</span
        >
        <span class="font-display text-ui-title font-semibold text-ink">{{ t('app.brand') }}</span>
      </h1>
      <span class="text-ui-caption text-muted">v{{ appVersion }}</span>
    </div>

    <UiSeparator />

    <div class="flex-1 px-5 pt-2 pb-1 overflow-y-auto">
      <div class="grid min-w-0 grid-cols-4 gap-1 mb-1">
        <StatCard
          :icon="Film"
          :label="t('stats.movie')"
          :value="stats.movie"
          :loading="!dataReady"
          accent="brand"
        />
        <StatCard
          :icon="Tv"
          :label="t('stats.tv')"
          :value="stats.tv"
          :loading="!dataReady"
          accent="violet"
        />
        <StatCard
          :icon="Music"
          :label="t('stats.music')"
          :value="stats.music"
          :loading="!dataReady"
          accent="rose"
        />
        <StatCard
          :icon="Book"
          :label="t('stats.book')"
          :value="stats.book"
          :loading="!dataReady"
          accent="amber"
        />
        <StatCard
          :icon="Gamepad2"
          :label="t('stats.game')"
          :value="stats.game"
          :loading="!dataReady"
          accent="teal"
        />
        <StatCard
          :icon="ShieldAlert"
          :label="t('stats.jav')"
          :value="stats.jav"
          :loading="!dataReady"
          accent="red"
        />
        <StatCard
          :icon="Play"
          :label="t('stats.bilibili')"
          :value="stats.bilibili"
          :loading="!dataReady"
          accent="blue"
        />
        <StatCard
          :icon="Play"
          :label="t('stats.youtube')"
          :value="stats.youtube"
          :loading="!dataReady"
          accent="green"
        />
      </div>

      <UiCard class="mb-1 overflow-hidden">
        <UiCardContent class="flex items-center justify-between py-1 px-5">
          <span class="text-ui-small text-muted">{{ t('stats.total') }}</span>
          <span class="text-ui-display font-bold tracking-tight text-ink truncate tabular-nums">
            <UiSkeleton v-if="!dataReady" class="ml-auto" width="5rem" height="2rem" />
            <template v-else>{{ stats.total.toLocaleString() }}</template>
          </span>
        </UiCardContent>
      </UiCard>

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
