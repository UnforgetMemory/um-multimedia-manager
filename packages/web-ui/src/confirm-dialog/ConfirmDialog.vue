<script setup lang="ts">
/**
 * 二次确认对话框：危险/不可逆操作的统一入口（删除、覆盖保存等）。
 * 组合 UiDialog + UiButton：Escape/遮罩 → cancel；默认按钮顺序「取消在前」，
 * 面板打开时焦点落在面板上，Tab 先到取消，避免误触危险的确认键。
 * `hint` 同时接进 `aria-describedby`（读屏先播标题、再播后果说明）。
 */
import UiButton from '../button/Button.vue';
import UiDialog from '../dialog/Dialog.vue';

withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    /** 后果/范围说明：视觉上在标题下，同时也作为对话框的 aria description。 */
    hint?: string;
    confirmLabel: string;
    cancelLabel: string;
    /** 确认键语气：危险操作 danger（默认），普通覆盖 primary。 */
    tone?: 'danger' | 'primary';
    /** 确认动作在途：两个按钮都禁用，确认键显示 loading。 */
    loading?: boolean;
    /**
     * 忙碌播报文案（可选）：loading 期间渲染为 sr-only 的 `role="status"`，
     * 读屏在提交在途时可获知「正在保存/删除」——loading 按钮文本被 spinner 替换时不丢反馈。
     */
    busyLabel?: string;
    panelClass?: string;
    /** 面板宽度：sm（默认，确认文案）| md（含逐表预览等宽内容）。 */
    width?: 'sm' | 'md';
  }>(),
  { hint: '', tone: 'danger', loading: false, panelClass: '', busyLabel: '', width: 'sm' },
);

const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>

<template>
  <UiDialog
    :open="open"
    :title="title"
    :description="hint || undefined"
    :panel-class="panelClass"
    :width="width"
    initial-focus="first"
    :before-close="loading ? () => false : undefined"
    @close="emit('cancel')"
  >
    <template v-if="$slots.title" #title><slot name="title" /></template>
    <span v-if="loading && busyLabel" class="sr-only" role="status">{{ busyLabel }}</span>
    <!-- 默认插槽：确认框的「额外可见面」（风险提示、details、逐表预览矩阵等）。 -->
    <slot />
    <div class="flex justify-end gap-2">
      <UiButton variant="ghost" :disabled="loading" @click="emit('cancel')">
        {{ cancelLabel }}
      </UiButton>
      <UiButton :variant="tone" :loading="loading" @click="emit('confirm')">
        {{ confirmLabel }}
      </UiButton>
    </div>
  </UiDialog>
</template>
