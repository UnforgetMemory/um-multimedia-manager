<script setup lang="ts">
/**
 * 仪表台 KPI 小卡：标签在上（弱化）、数值在下（强调），布局本身表达层级，不叠说明文字。
 * 数值入场时做一次短促的 count-up（reduced-motion 直接落定），让"数据在长"而不是跳出来。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import DashboardCard from './DashboardCard.vue';

const props = withDefaults(
  defineProps<{
    label: string;
    value: string;
    /** 数值后缀（如 %），有值时参与 count-up 的显示拼接。 */
    suffix?: string;
  }>(),
  { suffix: '' },
);

const target = computed(() => {
  const parsed = Number(props.value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) && props.value.trim() !== '' ? parsed : null;
});

const decimals = computed(() => {
  const match = /\.(\d+)/.exec(props.value);
  return match ? Math.min(2, match[1]!.length) : 0;
});

const shown = ref<string | null>(null);
let animationFrame: number | null = null;

function cancelCountUp(): void {
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  animationFrame = null;
}

function startCountUp(): void {
  cancelCountUp();
  const value = target.value;
  const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (value === null || reduce) {
    shown.value = props.value + props.suffix;
    return;
  }
  const duration = 320;
  const start = performance.now();
  const tick = (now: number): void => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    shown.value = (value * eased).toFixed(decimals.value) + props.suffix;
    if (progress < 1) animationFrame = requestAnimationFrame(tick);
    else {
      animationFrame = null;
      shown.value = props.value + props.suffix;
    }
  };
  animationFrame = requestAnimationFrame(tick);
}

watch(() => [props.value, props.suffix], startCountUp, { immediate: true });
onBeforeUnmount(cancelCountUp);

const display = computed(() => shown.value ?? props.value + props.suffix);
</script>

<template>
  <DashboardCard data-analytics-kpi :interactive="false">
    <div class="p-4">
      <div class="text-ui-small text-muted">{{ label }}</div>
      <div class="mt-1 text-ui-title-lg font-bold text-ink tabular-nums">{{ display }}</div>
    </div>
  </DashboardCard>
</template>
