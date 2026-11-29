<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';
</script>

<script setup lang="ts">
/**
 * 按钮原语：品牌/次级/幽灵/危险四态，sm/md 两档。
 *
 * 视觉层次（primary）：品牌底 + 顶部高光 + 品牌色投影，形成「可按下」的实体感；
 * hover 抬升 1px 并加深投影，active 回到原位并换成内凹阴影——按压有去有回，
 * 不是把阴影直接关掉。所有时长/曲线取自 --ui-dur-* / --ui-ease-*。
 *
 * 尺寸：md = --ui-control-md（36px），sm = --ui-control-sm（30px）；与输入/下拉/分段同高。
 */
import { computed, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    loading?: boolean;
    block?: boolean;
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    type: 'button',
    disabled: false,
    loading: false,
    block: false,
  },
);

const emit = defineEmits<{ click: [event: MouseEvent] }>();

const buttonRef = ref<HTMLButtonElement | null>(null);

/**
 * 暴露 focus()：抽屉/对话框切换态时原按钮会被卸载，调用方需要把焦点还回来
 * （否则焦点掉到 body，键盘用户丢失位置）。
 */
defineExpose({ focus: () => buttonRef.value?.focus() });

const VARIANT: Record<ButtonVariant, string> = {
  primary: [
    'border-brand-solid bg-brand-solid text-brand-solid-ink shadow-primary',
    'hover:-translate-y-px hover:border-brand-solid-hover hover:bg-brand-solid-hover hover:shadow-primary-hover',
    'active:translate-y-0 active:shadow-press',
    'disabled:translate-y-0 disabled:shadow-none',
  ].join(' '),
  secondary: [
    'border-line-strong bg-surface text-ink',
    'hover:-translate-y-px hover:border-ink/25 hover:bg-surface-2 hover:shadow-card',
    'active:translate-y-0 active:bg-line/60 active:shadow-none',
  ].join(' '),
  ghost: [
    'border-transparent bg-transparent text-ink-soft',
    'hover:bg-surface-2 hover:text-ink',
    'active:bg-line/50 active:text-ink',
  ].join(' '),
  danger: [
    'border-transparent bg-transparent text-danger',
    'hover:bg-danger-soft hover:text-danger-ink',
    // 与 hover 同色会让"按下"毫无反馈；补内阴影做出按压感（与 primary 同一套语言）
    'active:bg-danger-soft active:shadow-press-soft',
  ].join(' '),
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-[var(--ui-control-sm)] px-3 text-ui-small',
  md: 'h-[var(--ui-control-md)] px-4 text-ui-body-sm',
};

const classes = computed(() => [
  'relative inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border [font-family:inherit] font-semibold',
  'select-none whitespace-nowrap',
  'transition-[background-color,border-color,color,box-shadow,transform,translate] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)]',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
  'disabled:pointer-events-none disabled:opacity-50',
  VARIANT[props.variant],
  SIZE[props.size],
  props.block ? 'w-full' : '',
]);
</script>

<template>
  <button
    ref="buttonRef"
    data-ui-button
    :type="type"
    :class="classes"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
    @click="emit('click', $event)"
  >
    <!-- 加载态：spinner 绝对居中覆盖，文案保留占位（`invisible`）⇒ 按钮宽度不抖 -->
    <span
      v-if="loading"
      class="pointer-events-none absolute inset-0 grid place-items-center"
      aria-hidden="true"
    >
      <span
        class="size-3 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
      />
    </span>
    <span :class="loading ? 'invisible' : ''"><slot /></span>
  </button>
</template>
