<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export type SkeletonRounded = 'sm' | 'md' | 'lg' | 'full';
</script>

<script setup lang="ts">
/**
 * 骨架占位原语：纯展示（`aria-hidden` + `role="presentation"`），不承载任何语义。
 * 支持单行/多行（末行 60% 宽）、宽度/高度/圆角；`motion-reduce:animate-none` 关停脉冲。
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    width?: string;
    height?: string;
    rounded?: SkeletonRounded;
    lines?: number;
  }>(),
  { width: '100%', height: '1rem', rounded: 'md', lines: 1 },
);

const ROUNDED: Record<SkeletonRounded, string> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  full: 'rounded-full',
};

const count = computed(() => Math.max(1, Math.floor(props.lines)));
const barClass = computed(() => [
  'block animate-pulse border border-line/60 bg-surface-2 motion-reduce:animate-none',
  ROUNDED[props.rounded],
]);
const containerStyle = computed(() => ({ width: props.width }));
const barStyle = computed(() => ({ height: props.height }));
const lastLineStyle = computed(() => (count.value > 1 ? { width: '60%' } : undefined));
</script>

<template>
  <div
    role="presentation"
    aria-hidden="true"
    class="flex flex-col gap-2 [font-family:inherit]"
    :style="containerStyle"
  >
    <span
      v-for="line in count"
      :key="line"
      :class="barClass"
      :style="[barStyle, line === count ? lastLineStyle : undefined]"
    />
  </div>
</template>
