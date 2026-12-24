<script setup lang="ts">
/**
 * 数据完整性审计面板（ADR-129）：按需只读体检，不修复数据。
 *
 * 独立组件控制 WarehouseView 行数；api 由父级注入（测试/preview base 一致）。
 */
import { computed, ref } from 'vue';
import type { WarehouseAudit } from '@umm/contracts/api-warehouse';
import { UiAlert, UiButton, UiCheckbox, UiConfirmDialog, pushToast } from '@umm/web-ui';
import { useI18n } from '../i18n';
import { describeError } from '../error-text';
import type { WarehouseApi } from './api';

const props = defineProps<{ api: WarehouseApi }>();
const { t } = useI18n();

const audit = ref<WarehouseAudit | null>(null);
const auditLoading = ref(false);
const auditError = ref('');
const cleanupOpen = ref(false);
const cleanupLoading = ref(false);
const deepAudit = ref(false);
const orphanTotal = computed(
  () => (audit.value?.marks.orphanLinks ?? 0) + (audit.value?.media.orphanLinks ?? 0),
);
const canCleanup = computed(() => orphanTotal.value > 0);

const auditIssues = computed(() => {
  if (audit.value === null) return 0;
  const a = audit.value;
  return (
    (a.integrity === 'ok' ? 0 : 1) +
    a.foreignKeys.violations +
    a.media.missingTitle +
    a.media.missingLinks +
    a.media.orphanLinks +
    a.media.outOfRangeYear +
    a.media.outOfRangeRuntime +
    a.marks.orphanLinks +
    a.records.invalidStatus +
    a.records.invalidRating
  );
});

async function runAudit(): Promise<void> {
  if (auditLoading.value) return;
  auditLoading.value = true;
  auditError.value = '';
  try {
    audit.value = (await props.api.fetchAudit({ deep: deepAudit.value })).audit;
  } catch (error: unknown) {
    auditError.value = describeError(error, t);
  } finally {
    auditLoading.value = false;
  }
}

async function cleanupOrphans(): Promise<void> {
  if (cleanupLoading.value) return;
  cleanupLoading.value = true;
  try {
    const result = await props.api.cleanupAuditOrphans();
    cleanupOpen.value = false;
    pushToast(
      t('warehouse.audit.cleanupDone', {
        count: result.deletedMarkLinks + result.deletedProviderLinks,
      }),
      { tone: 'success' },
    );
    await runAudit();
  } catch (error: unknown) {
    pushToast(describeError(error, t), { tone: 'error' });
  } finally {
    cleanupLoading.value = false;
  }
}

function exportAudit(): void {
  if (audit.value === null) return;
  const payload = JSON.stringify(
    { exportedAt: new Date().toISOString(), audit: audit.value },
    null,
    2,
  );
  const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `umm-audit-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <section class="wh-panel wh-audit" aria-labelledby="wh-audit-heading">
    <div class="wh-audit-head">
      <div>
        <h3 id="wh-audit-heading" class="wh-section-title">
          {{ t('warehouse.audit.heading') }}
        </h3>
        <p class="wh-section-hint">{{ t('warehouse.audit.hint') }}</p>
      </div>
      <div class="wh-audit-actions">
        <UiCheckbox v-model="deepAudit" :label="t('warehouse.audit.deep')" />
        <UiButton
          v-if="canCleanup"
          variant="secondary"
          :disabled="cleanupLoading"
          @click="cleanupOpen = true"
        >
          {{ t('warehouse.audit.cleanup') }}
        </UiButton>
        <UiButton variant="secondary" :loading="auditLoading" @click="runAudit">
          {{ t('warehouse.audit.run') }}
        </UiButton>
        <UiButton variant="secondary" :disabled="audit === null" @click="exportAudit">
          {{ t('warehouse.audit.export') }}
        </UiButton>
      </div>
    </div>
    <UiAlert v-if="auditError" tone="error" class="wh-alert">
      {{ auditError }}
    </UiAlert>
    <dl v-if="audit" class="wh-audit-list">
      <div>
        <dt>{{ t('warehouse.audit.integrity') }}</dt>
        <dd>{{ audit.integrity }}</dd>
      </div>
      <div>
        <dt>{{ t('warehouse.audit.schema') }}</dt>
        <dd>v{{ audit.schemaVersion }}</dd>
      </div>
      <div>
        <dt>{{ t('warehouse.audit.foreignKeys') }}</dt>
        <dd>
          {{
            audit.foreignKeys.checked
              ? t('warehouse.audit.foreignKeysChecked')
              : t('warehouse.audit.foreignKeysQuick')
          }}
          · {{ audit.foreignKeys.violations }}
        </dd>
      </div>
      <div>
        <dt>{{ t('warehouse.audit.media') }}</dt>
        <dd>
          {{
            t('warehouse.audit.mediaDetail', {
              total: audit.media.total,
              missingTitle: audit.media.missingTitle,
              missingLinks: audit.media.missingLinks,
              orphan: audit.media.orphanLinks,
              year: audit.media.outOfRangeYear,
              runtime: audit.media.outOfRangeRuntime,
            })
          }}
        </dd>
      </div>
      <div>
        <dt>{{ t('warehouse.audit.marks') }}</dt>
        <dd>
          {{
            t('warehouse.audit.marksDetail', {
              total: audit.marks.total,
              orphan: audit.marks.orphanLinks,
            })
          }}
        </dd>
      </div>
      <div>
        <dt>{{ t('warehouse.audit.records') }}</dt>
        <dd>
          {{
            t('warehouse.audit.recordsDetail', {
              tables: audit.records.tables,
              rows: audit.records.rows,
              status: audit.records.invalidStatus,
              rating: audit.records.invalidRating,
            })
          }}
        </dd>
      </div>
      <div>
        <dt>{{ t('warehouse.audit.events') }}</dt>
        <dd>
          {{
            t('warehouse.audit.eventsDetail', {
              total: audit.events.total,
              oldest: audit.events.oldestAt ?? t('warehouse.audit.never'),
            })
          }}
        </dd>
      </div>
    </dl>
    <p v-if="audit && auditIssues === 0" class="wh-audit-ok">
      {{ t('warehouse.audit.ok') }}
    </p>
    <p v-else-if="audit" class="wh-audit-bad">
      {{ t('warehouse.audit.issues', { count: auditIssues }) }}
    </p>

    <UiConfirmDialog
      :open="cleanupOpen"
      :title="t('warehouse.audit.cleanupTitle')"
      :hint="t('warehouse.audit.cleanupHint', { count: orphanTotal })"
      :confirm-label="t('warehouse.audit.cleanupConfirm')"
      :cancel-label="t('warehouse.audit.cleanupCancel')"
      :loading="cleanupLoading"
      :busy-label="t('warehouse.audit.cleanupBusy')"
      tone="danger"
      @cancel="cleanupOpen = false"
      @confirm="cleanupOrphans"
    />
  </section>
</template>
