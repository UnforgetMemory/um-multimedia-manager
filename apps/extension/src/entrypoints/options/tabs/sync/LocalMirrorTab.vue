<script setup lang="ts">
/**
 * 本地镜像（P5-3）——形态 A 手动同步的 UI 入口。
 *
 * 只含「裁决无关」面：server 地址设置 +「立即同步」按钮 + 最近一次结果。
 * 自动触发（chrome.alarms/写扩散）与 manifest 权限形态待裁决；落地后本页
 * 只需增补开关，同步通道（LOCAL_SERVER_SYNC）不变。
 */
import { UiButton, UiCard, UiCardContent, UiCardHeader, UiField, UiInput } from '@umm/web-ui';
import { ref, computed } from 'vue';
import { Store } from '@/engine/database';
import { STORAGE_KEYS } from '@/libraries/config';
import { safeSendMessage } from '@/libraries/utils/context';
import { useI18n } from 'vue-i18n';
import { useToast } from '@/feature/composables/use-toast';
import { useStorageMirror } from '@/feature/composables/use-storage-mirror';
import SectionContainer from '@/libraries/ui/section-container/SectionContainer.vue';
import SectionHeader from '@/libraries/ui/section-header/SectionHeader.vue';
import type { LocalServerSyncResult, MessageResponse } from '@/types';

const { t } = useI18n();
const toast = useToast();

const serverUrl = ref('');
const syncing = ref(false);
const lastResult = ref<LocalServerSyncResult | null>(null);

const failedOutcomes = computed(() => (lastResult.value?.outcomes ?? []).filter((o) => !o.ok));

// Cross-tab sync：server 地址跨 tab 变更逐字段应用（与 SettingsTab/WebDAVTab 同一 composable）。
useStorageMirror({
  keys: [STORAGE_KEYS.LOCAL_SERVER_URL],
  apply: (changes) => {
    const v = changes[STORAGE_KEYS.LOCAL_SERVER_URL]?.newValue;
    serverUrl.value = typeof v === 'string' ? v : '';
  },
  // 首读装载在挂监听前完成，避免装载结果覆盖刚收到的跨 tab 变更。
  start: async () => {
    const settings = await Store.getSettings();
    serverUrl.value = settings.localServerUrl || '';
  },
});

async function saveServerUrl(): Promise<void> {
  const value = serverUrl.value.trim();
  if (value && !/^https?:\/\//i.test(value)) {
    toast.error(t('mirror.urlInvalid'));
    return;
  }
  try {
    await Store.updateSettings({ localServerUrl: value });
    serverUrl.value = value;
    toast.success(t('toast.configSaved'));
  } catch (e: unknown) {
    toast.error(t('toast.saveFailed'), String(e));
  }
}

async function syncNow(): Promise<void> {
  if (syncing.value) return;
  syncing.value = true;
  try {
    const r = (await safeSendMessage({ type: 'LOCAL_SERVER_SYNC' }, { timeout: 120_000 })) as
      | MessageResponse<'LOCAL_SERVER_SYNC'>
      | undefined;
    if (!r || !r.success) {
      toast.error(t('mirror.syncFailed'), r && !r.success ? r.error : undefined);
      return;
    }
    lastResult.value = r.data;
    if (r.data.failed === 0) {
      toast.success(t('mirror.syncDone', { pushed: r.data.pushed, accepted: r.data.accepted }));
    } else {
      toast.error(t('mirror.syncPartial', { failed: r.data.failed, total: r.data.stores }));
    }
  } catch (e: unknown) {
    toast.error(t('mirror.syncFailed'), String(e));
  } finally {
    syncing.value = false;
  }
}
</script>

<template vapor>
  <SectionContainer class="mx-auto w-full max-w-2xl 4xl:max-w-3xl 6xl:max-w-4xl">
    <UiCard>
      <UiCardHeader class="pb-3">
        <SectionHeader :title="t('mirror.title')" />
      </UiCardHeader>
      <UiCardContent class="flex flex-col gap-4">
        <p class="m-0 text-ui-small text-muted">{{ t('mirror.hint') }}</p>
        <UiField :label="t('common.serverUrl')">
          <UiInput
            v-model="serverUrl"
            placeholder="http://127.0.0.1:8787"
            :aria-label="t('common.serverUrl')"
          />
        </UiField>
        <UiButton block variant="secondary" @click="saveServerUrl">
          {{ t('common.saveConfig') }}
        </UiButton>
        <UiButton block variant="primary" :loading="syncing" @click="syncNow">
          {{ syncing ? t('common.syncing') : t('mirror.syncNow') }}
        </UiButton>
      </UiCardContent>
    </UiCard>

    <UiCard v-if="lastResult">
      <UiCardHeader class="pb-3">
        <SectionHeader :title="t('mirror.lastResult')" />
      </UiCardHeader>
      <UiCardContent class="flex flex-col gap-2">
        <p class="m-0 text-ui-small text-muted">
          {{
            t('mirror.resultLine', {
              pushed: lastResult.pushed,
              stores: lastResult.stores,
              accepted: lastResult.accepted,
              removed: lastResult.removed,
            })
          }}
        </p>
        <ul v-if="failedOutcomes.length" class="flex flex-col gap-1">
          <li
            v-for="outcome in failedOutcomes"
            :key="outcome.store"
            class="text-ui-body text-orange-500"
            :title="outcome.ok ? '' : outcome.error"
          >
            {{ outcome.store }}
          </li>
        </ul>
      </UiCardContent>
    </UiCard>
  </SectionContainer>
</template>
