<script setup lang="ts">
import { UiBadge, UiButton, UiEmptyState, UiIcon } from '@umm/web-ui';
import { useI18n } from '../i18n';
import { kindIcon } from '../movies/media-kind-presentation';
import type { WarehouseDistributionRow } from './presentation';

const props = defineProps<{
  kinds: WarehouseDistributionRow[];
  statuses: WarehouseDistributionRow[];
}>();
const emit = defineEmits<{
  'filter-kind': [kind: string];
  'filter-status': [status: string];
}>();
const { t } = useI18n();
</script>

<template>
  <section class="wh-panel" aria-labelledby="wh-kinds-heading">
    <h3 id="wh-kinds-heading" class="wh-section-title">{{ t('warehouse.kinds.heading') }}</h3>
    <p class="wh-section-hint">{{ t('warehouse.kinds.hint') }}</p>
    <UiEmptyState
      v-if="props.kinds.length === 0"
      compact
      :title="t('warehouse.kinds.emptyTitle')"
      :hint="t('warehouse.kinds.emptyHint')"
    />
    <ul v-else class="wh-bars">
      <li v-for="row in props.kinds" :key="row.key" class="wh-bar-row">
        <UiButton
          type="button"
          variant="ghost"
          class="wh-bar-row-button"
          :title="t('warehouse.distribution.filterKind', { kind: t(row.labelKey ?? row.key) })"
          @click="emit('filter-kind', row.key)"
        >
          <span class="wh-bar-head">
            <span class="wh-bar-label">
              <UiIcon :name="kindIcon(row.key)" :size="14" aria-hidden="true" />
              {{ t(row.labelKey ?? row.key) }}
            </span>
            <span class="wh-bar-value">
              {{ t('warehouse.distribution.value', { count: row.count, percent: row.percent }) }}
              <template v-if="row.average !== null">
                · {{ t('warehouse.kinds.average', { value: row.average.toFixed(1) }) }}
              </template>
            </span>
          </span>
          <span class="wh-bar-track" aria-hidden="true">
            <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
          </span>
        </UiButton>
      </li>
    </ul>
  </section>

  <section class="wh-panel" aria-labelledby="wh-status-heading">
    <h3 id="wh-status-heading" class="wh-section-title">{{ t('warehouse.status.heading') }}</h3>
    <p class="wh-section-hint">{{ t('warehouse.status.hint') }}</p>
    <UiEmptyState
      v-if="props.statuses.length === 0"
      compact
      :title="t('warehouse.status.emptyTitle')"
      :hint="t('warehouse.status.emptyHint')"
    />
    <ul v-else class="wh-bars">
      <li v-for="row in props.statuses" :key="row.key" class="wh-bar-row">
        <UiButton
          type="button"
          variant="ghost"
          class="wh-bar-row-button"
          :title="
            t('warehouse.distribution.filterStatus', {
              status: t(row.labelKey ?? `status.${row.key}`),
            })
          "
          @click="emit('filter-status', String(row.key))"
        >
          <span class="wh-bar-head">
            <span class="wh-bar-label">
              <UiBadge :status="Number(row.key)" />
              {{ t(row.labelKey ?? `status.${row.key}`) }}
            </span>
            <span class="wh-bar-value">
              {{ t('warehouse.distribution.value', { count: row.count, percent: row.percent }) }}
            </span>
          </span>
          <span class="wh-bar-track" aria-hidden="true">
            <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
          </span>
        </UiButton>
      </li>
    </ul>
  </section>
</template>
