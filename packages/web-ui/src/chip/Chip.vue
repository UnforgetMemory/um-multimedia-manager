<script setup lang="ts">
/**
 * 标签胶囊：可交互（筛选/打标）或静态展示；颜色由用户数据给定（CSS 变量注入）。
 * `size="sm"` 去壳（无边框/底色）用于卡片标签行；`dot=false` 用于 provenance 等纯文本场景。
 * 交互态：hover 描边提亮、active 下沉 1px、disabled 交给 UA 指针禁用（不残留 hover）。
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    color?: string;
    count?: number;
    pressed?: boolean;
    interactive?: boolean;
    disabled?: boolean;
    dot?: boolean;
    size?: 'sm' | 'md';
    title?: string;
  }>(),
  {
    color: '',
    count: undefined,
    pressed: false,
    interactive: true,
    disabled: false,
    dot: true,
    size: 'md',
    title: '',
  },
);

const emit = defineEmits<{ click: [] }>();

const style = computed(() => (props.color ? { '--chip-color': props.color } : undefined));

/** 只有「可交互且未禁用」才拿到 hover/active，避免 disabled 残留 hover 效果。 */
const stateClass = computed(() => {
  if (!props.interactive || props.disabled) return '';
  if (props.size === 'sm') return 'active:translate-y-px';
  return props.pressed
    ? 'hover:brightness-[0.97] active:translate-y-px'
    : 'hover:border-line-strong active:translate-y-px';
});

const cursorClass = computed(() => {
  if (!props.interactive) return 'cursor-default';
  return props.disabled ? 'cursor-not-allowed' : 'cursor-pointer';
});

const classes = computed(() => [
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full leading-none min-h-6 transition-[background-color,border-color,color,box-shadow,filter,transform,translate] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] [font-family:inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
  props.size === 'sm'
    ? 'border-0 bg-transparent px-0 py-0 text-ui-caption'
    : 'border px-2.5 py-1 text-ui-small',
  cursorClass.value,
  props.size === 'sm'
    ? 'text-muted'
    : props.pressed
      ? 'border-[color-mix(in_oklab,var(--chip-color,var(--color-brand))_55%,transparent)] bg-[color-mix(in_oklab,var(--chip-color,var(--color-brand))_14%,var(--color-surface))] font-semibold text-ink'
      : 'border-line bg-surface-2 text-ink-soft',
  stateClass.value,
  props.disabled ? 'pointer-events-none opacity-50' : '',
]);
</script>

<template>
  <button
    data-ui-chip
    v-if="interactive"
    type="button"
    :class="classes"
    :style="style"
    :aria-pressed="pressed"
    :disabled="disabled"
    :title="title || undefined"
    @click="emit('click')"
  >
    <span
      v-if="dot"
      class="shrink-0 rounded-full bg-[var(--chip-color,var(--color-brand))]"
      :class="size === 'sm' ? 'size-1.5' : 'size-2'"
      aria-hidden="true"
    />
    <slot />
    <span v-if="count !== undefined" class="text-ui-caption text-muted">{{ count }}</span>
  </button>
  <span v-else data-ui-chip :class="classes" :style="style" :title="title || undefined">
    <span
      v-if="dot"
      class="shrink-0 rounded-full bg-[var(--chip-color,var(--color-brand))]"
      :class="size === 'sm' ? 'size-1.5' : 'size-2'"
      aria-hidden="true"
    />
    <slot />
  </span>
</template>
