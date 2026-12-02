<script setup lang="ts">
/**
 * 角标 / 状态标签：两种表达方式共用一套几何（11px、pill、语义色）。
 *
 * - `status`：记录状态码（0 none / 1 wish / 2 done / 3 doing）→ 彩色圆点；
 * - `tone`：语义色调（success / warning / danger / brand / neutral）→ 柔和底 + 同族文字。
 *
 * 半透明底 + backdrop-blur 保证压在海报上仍可读；暗色下描边自动加深。
 */
import { computed } from 'vue';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const props = withDefaults(
  defineProps<{
    /** 记录状态码（0 none / 1 wish / 2 done / 3 doing）；未知值退化为中性点。 */
    status?: number;
    tone?: BadgeTone;
    dot?: boolean;
  }>(),
  { status: undefined, tone: 'neutral', dot: true },
);

const DOT: Record<number, string> = {
  0: 'bg-st-none',
  1: 'bg-st-wish',
  2: 'bg-st-done',
  3: 'bg-st-doing',
};

const dotClass = computed(() =>
  props.status === undefined ? 'bg-muted' : (DOT[props.status] ?? 'bg-muted'),
);

/** 色调 → 柔和底 + 同族墨色（ADR-019 D2：彩色小字走 4.5:1 文字档）。 */
const TONE: Record<BadgeTone, string> = {
  neutral: 'border-line-strong/60 bg-surface/85 text-ink shadow-badge',
  brand: 'border-brand/40 bg-brand-soft/90 text-brand',
  success: 'border-success/35 bg-success-soft text-success-ink',
  warning: 'border-warn/35 bg-warn-soft text-warn-ink',
  danger: 'border-danger/35 bg-danger-soft text-danger-ink',
};

const classes = computed(() => [
  'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-ui-caption font-semibold backdrop-blur-sm',
  TONE[props.tone],
]);
</script>

<template>
  <span :class="classes">
    <span v-if="dot" class="size-[7px] rounded-full" :class="dotClass" aria-hidden="true" />
    <slot />
  </span>
</template>
