<script setup lang="ts">
import { UiAlert, UiSeparator, UiBadge, UiEmptyState } from '@umm/web-ui';
import { Store } from '@/engine/database';
import type { StoreRecord } from '@/types';
import { RefreshCw, Star } from '@/libraries/ui/icons';
import { JAV_IDS_STORE_NAME } from '@/provider/adult-av/models';
import SectionContainer from '@/libraries/ui/section-container/SectionContainer.vue';
import { useToast } from '@/feature/composables/use-toast';
import { errorMessage } from '@/libraries/utils/error-message';

import { PlatformSearchForm } from '@/libraries/ui/platform-search-form';
import { PLATFORM_OPTIONS, JAV_SOURCE_OPTIONS } from '../constants';
import { useRecordLookup, type LookupTarget } from '../use-record-lookup';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
const toast = useToast();

interface LinkedQueryResult {
  source: {
    provider: string;
    type: string;
    providerId: string;
    url: string;
    status: number;
    rating: number;
    updatedAt: string;
  };
  linked: Array<{
    provider: string;
    type: string;
    providerId: string;
    url: string;
    status: number;
    rating: number;
    updatedAt: string;
    storeName: string;
  }>;
}

/** 查库回调：单条记录 + linkedIds 关联批量读（只有 parse 成功的 target 会进来）。 */
async function queryLinkedData(target: LookupTarget): Promise<LinkedQueryResult | null> {
  if (target.provider === 'jav_ids') {
    // Query jav_ids store
    const record = await Store.dbGet(JAV_IDS_STORE_NAME, target.providerId);
    if (!record) return null;
    return {
      source: {
        provider: 'jav_ids',
        type: 'jav_ids',
        providerId: target.providerId,
        url: record.url || '',
        status: record.status ?? 2,
        rating: record.rating || 0,
        updatedAt: record.updatedAt || '',
      },
      linked: [],
    };
  }
  // Query regular record store
  const storeName = `${target.provider}_records`;
  const key = `${target.type}::${target.providerId}`;
  const record = await Store.dbGet(storeName, key);
  if (!record) return null;
  const source = {
    provider: target.provider,
    type: target.type,
    providerId: target.providerId,
    url: record.url,
    status: record.status,
    rating: record.rating,
    updatedAt: record.updatedAt,
  };
  // Bulk read replaces the previous N sequential dbGet round-trips:
  // one dbGetBulk per distinct store; output order follows linkedIds
  // insertion order regardless of batch completion order.
  const targets: Array<{ provider: string; type: string; providerId: string }> = [];
  for (const [lp, lk] of Object.entries(record.linkedIds || {})) {
    if (!lk) continue;
    let lt: string, lpid: string;
    // WHY !: guarded by lk.includes('::') ⇒ split yields ≥2 defined segments
    if (lk.includes('::')) {
      const sep = lk.split('::');
      lt = sep[0]!;
      lpid = sep[1]!;
    } else {
      lt = target.type;
      lpid = lk;
    }
    targets.push({ provider: lp, type: lt, providerId: lpid });
  }
  const keysByStore = new Map<string, string[]>();
  for (const linked of targets) {
    const store = `${linked.provider}_records`;
    const keys = keysByStore.get(store) ?? [];
    keys.push(`${linked.type}::${linked.providerId}`);
    keysByStore.set(store, keys);
  }
  const stores = [...keysByStore.entries()];
  const batches = await Promise.all(stores.map(([store, keys]) => Store.dbGetBulk(store, keys)));
  const found = new Map<string, StoreRecord>();
  batches.forEach((entries, i) => {
    const store = stores[i]![0];
    for (const { key: entryKey, record: entryRecord } of entries)
      found.set(`${store}::${entryKey}`, entryRecord);
  });
  const linked: LinkedQueryResult['linked'] = targets.map((linkedTarget) => {
    const lr = found.get(
      `${linkedTarget.provider}_records::${linkedTarget.type}::${linkedTarget.providerId}`,
    );
    return {
      provider: linkedTarget.provider,
      type: linkedTarget.type,
      providerId: linkedTarget.providerId,
      url: lr?.url || '',
      status: lr?.status ?? -1,
      rating: lr?.rating || 0,
      updatedAt: lr?.updatedAt || '',
      storeName: `${linkedTarget.provider}_records`,
    };
  });
  return { source, linked };
}

const {
  input: linkedInput,
  platform: linkedSelectedPlatform,
  domain: linkedSelectedDomain,
  javSource: linkedSelectedJavSource,
  isQuerying: isLinkedQuerying,
  hasQueryed,
  result: linkedQueryResult,
} = useRecordLookup<LinkedQueryResult>({
  query: queryLinkedData,
  onError: (error) => {
    toast.error(t('common.loadFailed'), errorMessage(error));
  },
});

function getPlatformLabel(p: string): string {
  const labels: Record<string, string> = {
    douban: t('platform.douban'),
    imdb: t('platform.imdb'),
    neodb: t('platform.neodb'),
    tmdb: t('platform.tmdb'),
    bilibili: t('platform.bilibili'),
    youtube: t('platform.youtube'),
    bangumi: t('platform.bangumi'),
    local: t('platform.local'),
    jav_ids: t('platform.jav'),
  };
  return labels[p] || p;
}
function getStatusText(s: number, type: string): string {
  const isMusic = type === 'music';
  const labels: Record<number, string> = {
    [-1]: t('common.noData'),
    0: isMusic ? t('common.unlistened') : t('common.unwatched'),
    1: t('common.wish'),
    2: isMusic ? t('common.listened') : t('common.watched'),
    3: t('common.doing'),
  };
  return labels[s] || '';
}
</script>

<template vapor>
  <SectionContainer class="mx-auto w-full max-w-2xl 4xl:max-w-3xl 6xl:max-w-4xl">
    <PlatformSearchForm
      v-model:platform="linkedSelectedPlatform"
      v-model:domain="linkedSelectedDomain"
      v-model:javSource="linkedSelectedJavSource"
      v-model:search="linkedInput"
      :platform-options="PLATFORM_OPTIONS"
      :jav-source-options="JAV_SOURCE_OPTIONS"
      search-description=""
    />

    <div class="min-h-[60px]">
      <Transition name="fade" mode="out-in">
        <!-- Querying state -->
        <UiAlert v-if="isLinkedQuerying" key="querying" tone="info">
          <template #icon>
            <RefreshCw class="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          </template>
          {{ t('common.loading') }}
        </UiAlert>

        <!-- Query result -->
        <div v-else-if="linkedQueryResult" key="result" class="flex flex-col gap-4">
          <div class="p-[var(--umm-card-padding)] border border-border rounded-lg bg-fill-muted/30">
            <div class="flex items-center justify-between mb-3">
              <h4 class="text-ui-title font-semibold text-ink">
                {{ t('common.search') }}
              </h4>
              <UiBadge :dot="false" class="text-ui-small">{{
                getPlatformLabel(linkedQueryResult.source.provider)
              }}</UiBadge>
            </div>
            <div class="flex flex-col gap-2 text-ui-body">
              <div class="flex items-center justify-between">
                <span class="text-muted">{{ t('common.mediaType') }}</span
                ><span class="font-semibold">{{ linkedQueryResult.source.type }}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-muted">ID</span
                ><span class="text-ui-mono text-ui-small">{{
                  linkedQueryResult.source.providerId
                }}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-muted">{{ t('common.status') }}</span
                ><UiBadge :status="linkedQueryResult.source.status" class="text-ui-small">{{
                  getStatusText(linkedQueryResult.source.status, linkedQueryResult.source.type)
                }}</UiBadge>
              </div>
              <div
                v-if="linkedQueryResult.source.rating > 0"
                class="flex items-center justify-between"
              >
                <span class="text-muted">{{ t('common.rating') }}</span
                ><span class="font-semibold flex items-center gap-1"
                  ><Star class="h-3 w-3 text-yellow-500" />{{
                    linkedQueryResult.source.rating
                  }}/10</span
                >
              </div>
            </div>
          </div>
          <div v-if="linkedQueryResult.linked.length > 0">
            <UiSeparator class="my-4" />
            <h4 class="text-ui-title font-semibold text-ink mb-3">
              {{ t('nav.linked') }}
            </h4>
            <div class="flex flex-col gap-3">
              <div
                v-for="(item, i) in linkedQueryResult.linked"
                :key="i"
                class="p-3 border border-border rounded-lg"
                :class="{ 'bg-fill-muted/20': item.status === -1 }"
              >
                <div class="flex items-center justify-between mb-2">
                  <div class="flex items-center gap-2">
                    <UiBadge :dot="false" class="text-ui-small">{{
                      getPlatformLabel(item.provider)
                    }}</UiBadge
                    ><span class="text-ui-small text-muted">{{ item.type }}</span>
                  </div>
                  <UiBadge :status="item.status" class="text-ui-small">{{
                    getStatusText(item.status, item.type)
                  }}</UiBadge>
                </div>
                <div class="flex flex-col gap-1 text-ui-body">
                  <div class="flex items-center justify-between">
                    <span class="text-muted">ID</span
                    ><span class="text-ui-mono text-ui-small">{{ item.providerId }}</span>
                  </div>
                  <div v-if="item.rating > 0" class="flex items-center justify-between">
                    <span class="text-muted">{{ t('common.rating') }}</span
                    ><span class="font-semibold flex items-center gap-1"
                      ><Star class="h-3 w-3 text-yellow-500" />{{ item.rating }}/10</span
                    >
                  </div>
                </div>
              </div>
            </div>
          </div>
          <UiEmptyState v-else compact :title="t('common.noData')" />
        </div>

        <!-- Not found -->
        <UiEmptyState
          v-else-if="linkedInput && hasQueryed && !isLinkedQuerying"
          key="notfound"
          compact
          :title="t('common.noRecordInDb')"
        />
      </Transition>
    </div>
  </SectionContainer>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}
.fade-enter-from {
  opacity: 0;
  transform: translateY(-8px);
}
.fade-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
