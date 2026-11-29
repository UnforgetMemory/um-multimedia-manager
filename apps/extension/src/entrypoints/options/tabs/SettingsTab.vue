<script setup lang="ts">
import { ref, computed, watch, onUnmounted, nextTick } from 'vue';
import { Store } from '@/engine/database';
import { STORAGE_KEYS } from '@/libraries/config';
import { useI18n } from 'vue-i18n';
import type { AppSettings } from '@/types';
import { useToast } from '@/feature/composables/use-toast';
import { useStorageMirror } from '@/feature/composables/use-storage-mirror';
import SectionHeader from '@/libraries/ui/section-header/SectionHeader.vue';
import SectionContainer from '@/libraries/ui/section-container/SectionContainer.vue';
import { UiButton, UiCard, UiField, UiInput, UiSelect, UiSwitch } from '@umm/web-ui';
import { SettingRow } from '@/libraries/ui/setting-row';

const { t } = useI18n();
const toast = useToast();

const neodbToken = ref('');
const autoSyncNeoDB = ref(false);
const debugEnabled = ref(false);
const logLevel = ref<AppSettings['logLevel']>('info');
const LOG_LEVEL_OPTIONS = [
  { value: 'debug', label: 'Debug', descKey: 'settings.logDebugDesc' as const },
  { value: 'info', label: 'Info', descKey: 'settings.logInfoDesc' as const },
  { value: 'warn', label: 'Warn', descKey: 'settings.logWarnDesc' as const },
  { value: 'error', label: 'Error', descKey: 'settings.logErrorDesc' as const },
] as const;

/** UiSelect 的选项形状（value + 组合了等级说明的本地化 label）。 */
const logLevelOptions = computed(() =>
  LOG_LEVEL_OPTIONS.map((opt) => ({
    value: opt.value,
    label: `${opt.label} — ${t(opt.descKey)}`,
  })),
);

let autoSyncInitialized = false;
let debugInitialized = false;

/**
 * Debounced save per source: one shared timer would let the second watcher
 * cancel the first's pending save (toggle auto-sync then debug within the
 * window → auto-sync change never persists, silently).
 */
type SaveSlot = 'autoSync' | 'debug';
const saveTimers = new Map<SaveSlot, ReturnType<typeof setTimeout>>();
const pendingSaves = new Map<SaveSlot, () => Promise<void>>();
function debouncedSave(slot: SaveSlot, fn: () => Promise<void>, ms = 300): void {
  const existing = saveTimers.get(slot);
  if (existing) clearTimeout(existing);
  pendingSaves.set(slot, fn);
  saveTimers.set(
    slot,
    setTimeout(() => {
      saveTimers.delete(slot);
      const due = pendingSaves.get(slot);
      pendingSaves.delete(slot);
      due?.().catch(() => {});
    }, ms),
  );
}
/** Unmount must not drop a pending save — fire it now instead. */
function flushPendingSaves(): void {
  for (const [slot, timer] of saveTimers) {
    clearTimeout(timer);
    saveTimers.delete(slot);
    const fn = pendingSaves.get(slot);
    pendingSaves.delete(slot);
    fn?.().catch(() => {});
  }
}

// 跨 tab 设置镜像：监听/重入窗口统一在 useStorageMirror（三处设置页同一实现）。
const mirror = useStorageMirror({
  keys: [
    STORAGE_KEYS.NEODB_TOKEN,
    STORAGE_KEYS.AUTO_SYNC_NEO_DB,
    STORAGE_KEYS.DEBUG_ENABLED,
    STORAGE_KEYS.LOG_LEVEL,
  ],
  apply: (changes) => {
    if (STORAGE_KEYS.NEODB_TOKEN in changes) {
      const v = changes[STORAGE_KEYS.NEODB_TOKEN]?.newValue;
      neodbToken.value = typeof v === 'string' ? v : '';
    }
    if (STORAGE_KEYS.AUTO_SYNC_NEO_DB in changes) {
      const v = changes[STORAGE_KEYS.AUTO_SYNC_NEO_DB]?.newValue;
      autoSyncNeoDB.value = typeof v === 'boolean' ? v : false;
    }
    if (STORAGE_KEYS.DEBUG_ENABLED in changes) {
      const v = changes[STORAGE_KEYS.DEBUG_ENABLED]?.newValue;
      debugEnabled.value = typeof v === 'boolean' ? v : false;
    }
    if (STORAGE_KEYS.LOG_LEVEL in changes) {
      const v = changes[STORAGE_KEYS.LOG_LEVEL]?.newValue;
      logLevel.value = v === 'debug' || v === 'info' || v === 'warn' || v === 'error' ? v : 'info';
    }
  },
  // 首读装载在挂监听前完成；等 nextTick 让表单同步渲染后再放开 watcher 回写。
  start: async () => {
    const settings = await Store.getSettings();
    neodbToken.value = settings.neodbToken || '';
    autoSyncNeoDB.value = settings.autoSyncNeoDB ?? false;
    debugEnabled.value = settings.debugEnabled ?? false;
    logLevel.value = settings.logLevel ?? 'info';
    await nextTick();
    autoSyncInitialized = true;
    debugInitialized = true;
  },
});

onUnmounted(() => {
  flushPendingSaves();
});

async function saveNeoDBToken() {
  try {
    await Store.updateSettings({ neodbToken: neodbToken.value.trim() });
    toast.success(t('toast.saved'));
  } catch (e: unknown) {
    toast.error(t('toast.saveFailed'), String(e));
  }
}

watch(autoSyncNeoDB, (v, oldV) => {
  if (!autoSyncInitialized || mirror.syncing()) return;
  debouncedSave('autoSync', async () => {
    try {
      await Store.updateSettings({ autoSyncNeoDB: v });
      toast.info(v ? t('toast.autoSyncEnabled') : t('toast.autoSyncDisabled'));
    } catch (e: unknown) {
      toast.error(t('toast.saveFailed'), String(e));
      autoSyncNeoDB.value = oldV as boolean;
    }
  });
});

watch([debugEnabled, logLevel], ([e, l], [oldE, oldL]) => {
  if (!debugInitialized || mirror.syncing()) return;
  debouncedSave('debug', async () => {
    try {
      await Store.updateSettings({ debugEnabled: e, logLevel: l });
      toast.info(e ? t('toast.logEnabled', { level: l }) : t('toast.logDisabled'));
    } catch (err: unknown) {
      toast.error(t('toast.saveFailed'), String(err));
      debugEnabled.value = oldE as boolean;
      logLevel.value = oldL as AppSettings['logLevel'];
    }
  });
});
</script>

<template vapor>
  <SectionContainer class="mx-auto w-full max-w-2xl 4xl:max-w-3xl 6xl:max-w-4xl">
    <UiCard class="flex flex-col gap-4 p-5">
      <SectionHeader :title="t('settings.neodbConfig')" />
      <UiField :label="t('settings.apiToken')" :hint="t('settings.autoSyncNeoDBDesc')">
        <UiInput
          v-model="neodbToken"
          type="password"
          :placeholder="t('settings.apiToken')"
          :aria-label="t('settings.apiToken')"
        />
      </UiField>
      <div class="flex">
        <UiButton variant="primary" @click="saveNeoDBToken">{{ t('settings.saveToken') }}</UiButton>
      </div>
      <div v-if="neodbToken.trim()">
        <SettingRow
          :label="t('settings.autoSyncNeoDB')"
          :description="t('settings.autoSyncNeoDBDesc')"
        >
          <UiSwitch v-model="autoSyncNeoDB" :aria-label="t('settings.autoSyncNeoDB')" />
        </SettingRow>
      </div>
    </UiCard>

    <UiCard class="flex flex-col gap-4 p-5">
      <SectionHeader :title="t('settings.debugLog')" />
      <SettingRow :label="t('settings.enableLog')" :description="t('settings.enableLogDesc')">
        <UiSwitch v-model="debugEnabled" :aria-label="t('settings.enableLog')" />
      </SettingRow>
      <Transition name="log">
        <div v-if="debugEnabled" class="flex flex-col gap-2">
          <UiField :label="t('settings.logLevel')">
            <UiSelect
              v-model="logLevel"
              :options="logLevelOptions"
              :aria-label="t('settings.logLevel')"
            />
          </UiField>
        </div>
      </Transition>
    </UiCard>
  </SectionContainer>
</template>

<style scoped>
.log-enter-active,
.log-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}
.log-enter-from,
.log-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
