<script setup lang="ts">
/**
 * 媒体库备份导入（ADR-126）：原生文件选择 → 解析校验 → 二次确认 → 增量导入。
 *
 * 独立组件控制 WarehouseView 行数；所有写操作复用 `backup-import.ts` 的纯逻辑 +
 * 最小 HTTP 面。导入成功后只发 `imported`，由父级刷新概览/事件。
 */
import { ref } from 'vue';
import type { MediaBackupResponse } from '@umm/contracts/api-media';
import { UiButton, UiConfirmDialog, pushToast } from '@umm/web-ui';
import { useI18n } from '../i18n';
import { describeError } from '../error-text';
import { parseMediaBackup } from './backup-parse';
import { createWarehouseApi } from './api';

const emit = defineEmits<{ imported: [] }>();
const { t } = useI18n();
const api = createWarehouseApi();

const backupFile = ref<HTMLInputElement | null>(null);
const pendingBackup = ref<MediaBackupResponse | null>(null);
const importing = ref(false);

function openPicker(): void {
  backupFile.value?.click();
}

/** 解析/校验成功才进入确认框；不直接写库。 */
async function onFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const parsed = parseMediaBackup(await file.text());
    if (!parsed.ok) {
      pushToast(t('warehouse.import.invalid'), { tone: 'error' });
      return;
    }
    pendingBackup.value = parsed.backup;
  } catch {
    pushToast(t('warehouse.import.invalid'), { tone: 'error' });
  }
}

/** 确认后增量导入：不覆盖现有条目；成功/失败计数进 toast。 */
async function confirmImport(): Promise<void> {
  if (pendingBackup.value === null || importing.value) return;
  importing.value = true;
  try {
    const summary = await api.importBackup(pendingBackup.value);
    pushToast(
      t('warehouse.import.done', {
        created: summary.created,
        skipped: summary.skipped,
        failed: 0,
      }),
      { tone: 'success' },
    );
    pendingBackup.value = null;
    emit('imported');
  } catch (error: unknown) {
    pushToast(t('warehouse.import.failed', { message: describeError(error, t) }), {
      tone: 'error',
    });
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <UiButton variant="secondary" @click="openPicker">
    {{ t('warehouse.import.open') }}
  </UiButton>
  <input
    ref="backupFile"
    class="sr-only"
    type="file"
    accept="application/json,.json"
    :aria-label="t('warehouse.import.open')"
    @change="onFile"
  />
  <UiConfirmDialog
    :open="pendingBackup !== null"
    :title="t('warehouse.import.title')"
    :hint="t('warehouse.import.hint', { count: pendingBackup?.media.length ?? 0 })"
    :confirm-label="t('warehouse.import.confirm')"
    :cancel-label="t('warehouse.import.cancel')"
    :loading="importing"
    :busy-label="t('warehouse.import.busy')"
    tone="primary"
    @cancel="pendingBackup = null"
    @confirm="confirmImport"
  >
    <ul class="wh-import-facts">
      <li>{{ t('warehouse.import.marks', { count: pendingBackup?.marks.length ?? 0 }) }}</li>
      <li>
        {{
          t('warehouse.import.unlinked', {
            count: pendingBackup?.media.filter((entry) => entry.links.length === 0).length ?? 0,
          })
        }}
      </li>
    </ul>
    <p class="wh-import-warning">{{ t('warehouse.import.warning') }}</p>
  </UiConfirmDialog>
</template>
