<script setup lang="ts">
/**
 * 「未保存修改」确认框（编辑抽屉与新建对话框共用）。
 *
 * 抽出来是为了让两条数据保护路径**文案与交互完全一致**：继续编辑（关闭确认框、保留输入）
 * 或放弃修改（调用方决定是关抽屉/退查看态/关对话框）。嵌套在父浮层内，凭浮层栈保证
 * Escape 只关这个确认框。
 */
import { UiButton, UiDialog } from '@umm/web-ui';
import { useI18n } from '../i18n';

defineProps<{ open: boolean }>();

const emit = defineEmits<{ close: []; discard: [] }>();

const { t } = useI18n();
</script>

<template>
  <UiDialog
    :open="open"
    :title="t('mv.unsaved.title')"
    panel-class="mv-modal"
    initial-focus="first"
    @close="emit('close')"
  >
    <p class="m-0 mb-4 text-ui-body text-ink-soft">{{ t('mv.unsaved.hint') }}</p>
    <div class="flex justify-end gap-2">
      <UiButton variant="ghost" @click="emit('close')">{{ t('mv.unsaved.keep') }}</UiButton>
      <UiButton variant="danger" @click="emit('discard')">{{ t('mv.unsaved.discard') }}</UiButton>
    </div>
  </UiDialog>
</template>
