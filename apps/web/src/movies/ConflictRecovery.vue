<script setup lang="ts">
/**
 * 409 冲突恢复横幅：展示服务端并发后的版本，恢复动作「加载最新」需二次确认
 * （会用服务端值覆盖当前未保存编辑）。从 MovieDetail 抽出：尺寸门禁 ≤600 行，
 * 且冲突恢复是一条独立交互路径，单独成件便于后续复用/测试。
 */
import { ref } from 'vue';
import { useI18n } from '../i18n';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { UiButton, UiConfirmDialog } from '@umm/web-ui';

const props = defineProps<{ current: MediaEntryResponse }>();
const emit = defineEmits<{ load: []; dismiss: [] }>();

const { t } = useI18n();
const pendingLoad = ref(false);
</script>

<template>
  <div class="mv-conflict" role="alert">
    <span
      ><strong>{{ t('mv.conflict.title') }}</strong> —
      {{ t('mv.conflict.body', { version: props.current.media.recordVersion }) }}</span
    >
    <div class="mv-row">
      <UiButton @click="pendingLoad = true">{{ t('mv.conflict.load') }}</UiButton>
      <UiButton variant="ghost" @click="emit('dismiss')">
        {{ t('mv.conflict.dismiss') }}
      </UiButton>
    </div>

    <UiConfirmDialog
      :open="pendingLoad"
      :title="t('mv.conflict.confirmTitle')"
      :hint="t('mv.conflict.confirmHint', { version: props.current.media.recordVersion })"
      :confirm-label="t('mv.conflict.load')"
      :cancel-label="t('mv.conflict.keepEditing')"
      tone="primary"
      @cancel="pendingLoad = false"
      @confirm="
        pendingLoad = false;
        emit('load');
      "
    />
  </div>
</template>
