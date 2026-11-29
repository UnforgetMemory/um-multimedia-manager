<script setup lang="ts">
/**
 * 记录详情对话框（从 App.vue 抽出：App 触达 600 行尺寸门禁）。
 *
 * 纯展示：记录键/URL/状态/评分/短评/时间/主平台/内部 id/版本/关联 id/来源戳。
 * URL 走 `safeRecordUrl` 白名单（非 http(s) 降级为纯文本「—」，防可点击 XSS）。
 */
import { useI18n } from './i18n';
import type { ListRecordsResponse } from '@umm/contracts/api';
import { UiButton, UiDialog } from '@umm/web-ui';
import { safeRecordUrl } from './url-safety';

type RecordEntry = ListRecordsResponse['entries'][number];

const props = defineProps<{
  /** 为空 = 关闭状态（UiDialog 自行处理过渡）。 */
  record: RecordEntry | null;
}>();

const emit = defineEmits<{ close: [] }>();

const { t, locale } = useI18n();

/** 更新时间：本地化可读格式（原始 ISO 保留在 title 里，验收/排障仍精确）。 */
function formatUpdatedAt(iso: string | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(ms);
}

function statusLabel(code: number): string {
  if (code === 0) return t('status.none');
  if (code === 1) return t('status.wish');
  if (code === 2) return t('status.done');
  if (code === 3) return t('status.doing');
  return String(code);
}
</script>

<template>
  <UiDialog
    :open="props.record !== null"
    :label="props.record ? props.record.key : ''"
    width="md"
    panel-class="detail-panel"
    @close="emit('close')"
  >
    <template v-if="props.record">
      <header class="detail-header">
        <h3 class="mono">{{ props.record.key }}</h3>
        <UiButton class="detail-close" size="sm" @click="emit('close')">
          {{ t('detail.close') }}
        </UiButton>
      </header>
      <dl class="detail-grid">
        <dt>{{ t('detail.url') }}</dt>
        <dd>
          <a
            v-if="safeRecordUrl(props.record.record.url)"
            :href="safeRecordUrl(props.record.record.url) ?? undefined"
            target="_blank"
            rel="noreferrer"
            >{{ props.record.record.url }}</a
          >
          <span v-else class="muted">—</span>
        </dd>
        <dt>{{ t('detail.status') }}</dt>
        <dd>{{ statusLabel(props.record.record.status) }}</dd>
        <dt>{{ t('detail.rating') }}</dt>
        <dd>{{ props.record.record.rating > 0 ? `${props.record.record.rating}/10` : '—' }}</dd>
        <dt>{{ t('detail.comment') }}</dt>
        <dd>{{ props.record.record.comment || '—' }}</dd>
        <dt>{{ t('detail.updated') }}</dt>
        <dd :title="props.record.record.updatedAt ?? undefined">
          {{ formatUpdatedAt(props.record.record.updatedAt) }}
        </dd>
        <dt>{{ t('detail.primaryPlatform') }}</dt>
        <dd>{{ props.record.record.primaryPlatform ?? '—' }}</dd>
        <dt>{{ t('detail.id') }}</dt>
        <dd class="mono">{{ props.record.record.id ?? t('detail.legacyId') }}</dd>
        <dt>{{ t('detail.version') }}</dt>
        <dd>
          schema {{ props.record.record.schemaVersion ?? '—' }} · rec
          {{ props.record.record.recordVersion ?? '—' }}
        </dd>
        <dt>{{ t('detail.linkedIds') }}</dt>
        <dd>
          <span v-if="Object.keys(props.record.record.linkedIds).length === 0">—</span>
          <span
            v-for="(linkKey, platform) in props.record.record.linkedIds"
            :key="platform"
            class="link-chip"
            >{{ platform }} → {{ linkKey }}</span
          >
        </dd>
        <dt>{{ t('detail.sources') }}</dt>
        <dd>
          <span
            v-if="
              !props.record.record.sources || Object.keys(props.record.record.sources).length === 0
            "
            >—</span
          >
          <span
            v-for="(source, field) in props.record.record.sources"
            :key="field"
            class="link-chip"
            >{{ field }} ← {{ source.source }} @ {{ source.at
            }}{{ source.manual ? t('detail.manual') : '' }}</span
          >
        </dd>
      </dl>
    </template>
  </UiDialog>
</template>
