<script setup lang="ts">
import { ref, computed } from 'vue';
import { Store } from '@/engine/database';
import type { Provider } from '@/libraries/config';
import type { StoreRecord } from '@/types';
import { manualSource, type MetadataSource } from '@umm/domain/record/metadata-sources';
import { useI18n } from 'vue-i18n';
import { UiAlert, UiButton, UiField, UiTextarea } from '@umm/web-ui';
import { Star, RefreshCw } from '@/libraries/ui/icons';
import { useToast } from '@/feature/composables/use-toast';
import { errorMessage } from '@/libraries/utils/error-message';
import { JAV_IDS_STORE_NAME } from '@/provider/adult-av/models';
import SectionContainer from '@/libraries/ui/section-container/SectionContainer.vue';

import { PlatformSearchForm } from '@/libraries/ui/platform-search-form';
import { PLATFORM_OPTIONS, JAV_SOURCE_OPTIONS } from '../constants';
import { useRecordLookup, type LookupTarget } from '../use-record-lookup';

const { t } = useI18n();
const toast = useToast();

interface RatingQueryRecord extends StoreRecord {
  type: string;
  provider: Provider | 'jav_ids';
  providerId: string;
}

const ratingValue = ref<number | null>(null);
const ratingComment = ref('');

/** 查库回调：单条记录（只有 parse 成功的 target 会进来）。 */
async function queryRecord(target: LookupTarget): Promise<RatingQueryRecord | null> {
  if (target.provider === 'jav_ids') {
    const record = await Store.dbGet(JAV_IDS_STORE_NAME, target.providerId);
    return record
      ? { ...record, type: 'jav_ids', provider: 'jav_ids', providerId: target.providerId }
      : null;
  }
  const storeName = `${target.provider}_records`;
  const key = `${target.type}::${target.providerId}`;
  const record = await Store.dbGet(storeName, key);
  return record
    ? {
        ...record,
        type: target.type,
        provider: target.provider as Provider,
        providerId: target.providerId,
      }
    : null;
}

const {
  input: ratingInput,
  platform: selectedPlatform,
  domain: selectedDomain,
  javSource: selectedJavSource,
  isQuerying,
  hasQueryed,
  result: ratingQueryResult,
  parse,
} = useRecordLookup<RatingQueryRecord>({
  query: queryRecord,
  onError: (error) => {
    toast.error(t('common.loadFailed'), errorMessage(error));
  },
});

const parseResult = computed(() => (ratingInput.value.trim() ? parse() : null));

function getStatusLabel(status: number, type: string): string {
  if (type === 'music') {
    const labels: Record<number, string> = {
      0: t('common.unlistened'),
      1: t('common.wish'),
      2: t('common.listened'),
      3: t('common.doing'),
    };
    return labels[status] || '';
  }
  const labels: Record<number, string> = {
    0: t('common.unwatched'),
    1: t('common.wish'),
    2: t('common.watched'),
    3: t('common.doing'),
  };
  return labels[status] || '';
}

async function saveRating() {
  if (!ratingInput.value.trim()) {
    toast.error(t('validation.cannotParse'));
    return;
  }
  if (!ratingValue.value || ratingValue.value < 1 || ratingValue.value > 10) {
    toast.error(t('common.ratingRequired'));
    return;
  }
  const parsed = parse();
  // A valid:false result still carries a truthy object echoing the raw input —
  // saving it would write `{type}::<garbage>` keys and broadcast record:updated.
  if (!parsed.valid) {
    toast.error(t('validation.cannotParse'), t(parsed.errorKey));
    return;
  }
  try {
    if (parsed.provider === 'jav_ids') {
      const existing = await Store.dbGet(JAV_IDS_STORE_NAME, parsed.providerId);
      await Store.dbPut(JAV_IDS_STORE_NAME, parsed.providerId, {
        url: parsed.url || existing?.url || '',
        status: existing?.status ?? 2,
        rating: ratingValue.value,
        comment: ratingComment.value || undefined,
        updatedAt: new Date().toISOString(),
        linkedIds: existing?.linkedIds ?? {},
      });
    } else {
      const storeName = `${parsed.provider}_records`;
      const key = `${parsed.type}::${parsed.providerId}`;
      const existing = await Store.dbGet(storeName, key);
      // Provenance（简报 provenance-wave-brief.md D1）：手工编辑＝字段级内联 manual 声明——
      // 只声明本次真正编辑的字段（rating；评论有输入才声明）；随旧值携带的 status
      // 不声明（否则会把未编辑字段误标 manual、冻死其后续采集推进）。
      const now = new Date().toISOString();
      const sources: Record<string, MetadataSource> = {
        ...(existing?.sources ?? {}),
        rating: manualSource(now),
      };
      if (ratingComment.value) sources.comment = manualSource(now);
      await Store.dbPut(storeName, key, {
        url: parsed.url,
        status: existing?.status ?? 1,
        rating: ratingValue.value,
        comment: ratingComment.value || undefined,
        updatedAt: now,
        linkedIds: existing?.linkedIds ?? {},
        sources,
      });
    }
    toast.success(t('toast.saved'));
    ratingInput.value = '';
    ratingValue.value = null;
    ratingComment.value = '';
    ratingQueryResult.value = null;
  } catch (e: unknown) {
    toast.error(t('toast.saveFailed'), errorMessage(e));
  }
}
</script>

<template vapor>
  <SectionContainer class="mx-auto w-full max-w-2xl 4xl:max-w-3xl 6xl:max-w-4xl">
    <PlatformSearchForm
      v-model:platform="selectedPlatform"
      v-model:domain="selectedDomain"
      v-model:javSource="selectedJavSource"
      v-model:search="ratingInput"
      :platform-options="PLATFORM_OPTIONS"
      :jav-source-options="JAV_SOURCE_OPTIONS"
    />

    <div class="flex flex-col gap-2 min-h-[40px]">
      <!-- Parse result -->
      <Transition name="fade" mode="out-in">
        <UiAlert
          v-if="ratingInput && parseResult && parseResult.valid"
          key="parse-ok"
          tone="success"
        >
          <span class="font-semibold">{{ parseResult.provider }} / {{ parseResult.type }}</span>
          <span class="text-ui-mono opacity-80">{{ parseResult.providerId }}</span>
        </UiAlert>
        <UiAlert
          v-else-if="ratingInput && parseResult && !parseResult.valid"
          key="parse-err"
          tone="error"
        >
          {{ t(parseResult.errorKey) }}
        </UiAlert>
      </Transition>

      <!-- Query state -->
      <Transition name="fade" mode="out-in">
        <UiAlert v-if="isQuerying" key="querying" tone="info">
          <template #icon>
            <RefreshCw class="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />
          </template>
          {{ t('common.loading') }}
        </UiAlert>

        <UiAlert
          v-else-if="ratingQueryResult && ratingQueryResult.status === 2"
          key="viewed"
          tone="success"
        >
          <span class="font-semibold">{{ t('common.savedToDb') }}</span>
          <span v-if="ratingQueryResult.rating">· {{ ratingQueryResult.rating }}/10</span>
          <span v-if="ratingQueryResult.comment" class="italic"
            >· "{{ ratingQueryResult.comment }}"</span
          >
        </UiAlert>

        <UiAlert v-else-if="ratingQueryResult" key="found" tone="info">
          <span class="font-semibold">{{ t('common.recordFound') }}</span>
          <span>· {{ getStatusLabel(ratingQueryResult.status, ratingQueryResult.type) }}</span>
          <span v-if="ratingQueryResult.rating">· {{ ratingQueryResult.rating }}/10</span>
        </UiAlert>

        <UiAlert v-else-if="ratingInput && hasQueryed && !isQuerying" key="notfound" tone="info">
          {{ t('common.noData') }}
        </UiAlert>
      </Transition>
    </div>

    <UiField :label="t('common.rating') + ' (1-10)'">
      <div class="grid grid-cols-5 gap-2">
        <UiButton
          v-for="i in 10"
          :key="i"
          :variant="ratingValue === i ? 'primary' : 'secondary'"
          @click="ratingValue = i"
        >
          {{ i }}
        </UiButton>
      </div>
    </UiField>

    <UiField :label="t('common.comment')">
      <UiTextarea
        v-model="ratingComment"
        :rows="3"
        :placeholder="t('common.comment')"
        :aria-label="t('common.comment')"
      />
    </UiField>

    <div class="flex">
      <UiButton variant="primary" @click="saveRating">
        <span class="inline-flex items-center gap-2">
          <Star class="size-4" aria-hidden="true" />
          {{ t('common.saveRating') }}
        </span>
      </UiButton>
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
