<script lang="ts">
/**
 * 公开类型：消费方用它标注按钮尺寸/风格（避免内联重复）。
 */
export type IconButtonSize = 'sm' | 'md';
export type IconButtonVariant = 'ghost' | 'secondary';
</script>

<script setup lang="ts">
/**
 * 图标按钮原语（纯图标、无可读文字）：**必须**提供 `label` 作为无障碍名。
 *
 * 为什么需要它：没有文字可读的按钮（关闭 ×、清空 ✕、工具栏图标）此前只能在业务里手写
 * `<button class="close">` —— 焦点环/悬停/按压/禁用/深色五套态都得重写一遍。
 * 这里复用与 `UiButton` 同一套几何（30/36 方形、控件圆角、同一过渡时长与曲线）与同一套态。
 *
 * 无障碍：`aria-label` 取 `label`；图标本身应标 `aria-hidden`（视觉装饰，语义已由 label 承担）。
 */
import { computed, useId } from 'vue';

const props = withDefaults(
  defineProps<{
    /** 无障碍名（必填）：无文字按钮的唯一可读来源。 */
    label: string;
    size?: IconButtonSize;
    variant?: IconButtonVariant;
    disabled?: boolean;
    type?: 'button' | 'submit';
    /** 鼠标悬浮提示；缺省用 label。 */
    title?: string;
  }>(),
  { size: 'md', variant: 'ghost', disabled: false, type: 'button', title: '' },
);

const emit = defineEmits<{ click: [event: MouseEvent] }>();

const uid = useId();
const buttonId = computed(() => `${uid}-icon-button`);

const classes = computed(() => [
  'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[var(--ui-radius-control)] border select-none [font-family:inherit]',
  'transition-[background-color,border-color,color,box-shadow] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)]',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
  'disabled:pointer-events-none disabled:opacity-50',
  props.size === 'sm'
    ? 'h-[var(--ui-control-sm)] w-[var(--ui-control-sm)] text-ui-title'
    : 'h-[var(--ui-control-md)] w-[var(--ui-control-md)] text-ui-title-lg',
  props.variant === 'secondary'
    ? 'border-line-strong bg-surface text-ink hover:border-ink/25 hover:bg-surface-2 active:bg-line/60'
    : 'border-transparent bg-transparent text-ink-soft hover:bg-surface-2 hover:text-ink active:bg-line/50',
]);
</script>

<template>
  <button
    :id="buttonId"
    :type="type"
    :class="classes"
    :disabled="disabled"
    :aria-label="label"
    :title="title || label"
    @click="emit('click', $event)"
  >
    <slot />
  </button>
</template>
