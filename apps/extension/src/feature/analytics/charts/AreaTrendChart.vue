<script setup lang="ts">
/**
 * 近 30 天趋势面积图（纯 SVG，无图表库依赖；颜色全部走 --ui-* 令牌，双主题自动适配）。
 *
 * 交互模型：
 * - 入场：折线自左向右画开、面积与数据点短暂淡入；reduced-motion 下保持静态。
 * - 悬停：竖参考线 + 高亮点 + 气泡显示「日期 · 条数」；离开复原。
 * - 键盘：Tab 聚焦图表后 ←/→ 逐日移动、Home/End 跳到首尾，Esc 清除；
 *   当前点通过 sr-only 实时区播报（图形本身不再依赖原生 title 气泡）。
 */
import { computed, ref, useId, watch } from 'vue';

interface TrendPoint {
  date: string;
  label: string;
  count: number;
}

const props = withDefaults(
  defineProps<{
    points: TrendPoint[];
    ariaLabel: string;
    height?: number;
  }>(),
  { height: 190 },
);

const uid = useId();
const W = 640;
const PAD = { top: 14, right: 10, bottom: 26, left: 10 };
const H = computed(() => props.height);
const baseline = computed(() => H.value - PAD.bottom);

const maxCount = computed(() => Math.max(1, ...props.points.map((point) => point.count)));
const total = computed(() => props.points.reduce((sum, point) => sum + point.count, 0));
const stepX = computed(() =>
  props.points.length > 1 ? (W - PAD.left - PAD.right) / (props.points.length - 1) : 0,
);

const coords = computed(() =>
  props.points.map((point, index) => ({
    ...point,
    x: PAD.left + index * stepX.value,
    y: baseline.value - (point.count / maxCount.value) * (baseline.value - PAD.top),
  })),
);

const linePath = computed(() => {
  const points = coords.value;
  if (points.length === 0) return '';
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
});

const areaPath = computed(() => {
  const points = coords.value;
  if (points.length === 0) return '';
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${linePath.value} L ${last.x} ${baseline.value} L ${first.x} ${baseline.value} Z`;
});

/** 折线总长（用于入场"画线"的 dash 长度；无须精确到亚像素）。 */
const lineLength = computed(() => {
  const points = coords.value;
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return Math.max(1, Math.round(length));
});

const gridLines = computed(() =>
  [0.25, 0.5, 0.75, 1].map((ratio) => baseline.value - ratio * (baseline.value - PAD.top)),
);

const lastPoint = computed(() => coords.value[coords.value.length - 1] ?? null);
const gradientId = computed(() => `umm-trend-${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`);

const activeIndex = ref<number | null>(null);

watch(
  () => props.points,
  () => {
    activeIndex.value = null;
  },
);

const activePoint = computed(() =>
  activeIndex.value === null ? null : (coords.value[activeIndex.value] ?? null),
);

function setIndexFromClientX(clientX: number, target: Element): void {
  const rect = target.getBoundingClientRect();
  if (rect.width === 0) return;
  const ratio = (clientX - rect.left) / rect.width;
  const x = ratio * W;
  const index = Math.round((x - PAD.left) / (stepX.value || 1));
  activeIndex.value = Math.min(coords.value.length - 1, Math.max(0, index));
}

function onMove(event: MouseEvent | PointerEvent): void {
  setIndexFromClientX(event.clientX, event.currentTarget as Element);
}

function onKeydown(event: KeyboardEvent): void {
  const count = coords.value.length;
  if (count === 0) return;
  const current = activeIndex.value ?? count - 1;
  let next = current;
  if (event.key === 'ArrowLeft') next = current - 1;
  else if (event.key === 'ArrowRight') next = current + 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else if (event.key === 'Escape') {
    activeIndex.value = null;
    return;
  } else return;
  event.preventDefault();
  activeIndex.value = Math.min(count - 1, Math.max(0, next));
}

/** 横向轴只保留少量日期（0/7/14/21/今天），用 HTML 渲染避免 SVG 拉伸文字。 */
const axisLabels = computed(() => {
  const indexes = [0, 7, 14, 21, coords.value.length - 1];
  const seen = new Set<number>();
  const labels: string[] = [];
  for (const index of indexes) {
    if (index < 0 || index >= coords.value.length || seen.has(index)) continue;
    seen.add(index);
    labels.push(coords.value[index]!.label);
  }
  return labels;
});
</script>

<template>
  <div data-analytics-trend class="relative flex h-full w-full flex-col gap-1">
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="min-h-36 w-full flex-1 overflow-visible outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      role="img"
      :aria-label="`${ariaLabel}（${total} 条记录；聚焦后用左右方向键逐日查看）`"
      preserveAspectRatio="none"
      tabindex="0"
      @pointermove="onMove"
      @pointerleave="activeIndex = null"
      @keydown="onKeydown"
      @blur="activeIndex = null"
    >
      <defs>
        <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style="stop-color: var(--ui-brand); stop-opacity: 0.32" />
          <stop offset="100%" style="stop-color: var(--ui-brand); stop-opacity: 0.02" />
        </linearGradient>
      </defs>
      <g aria-hidden="true">
        <line
          v-for="(y, index) in gridLines"
          :key="`g${index}`"
          :x1="PAD.left"
          :x2="W - PAD.right"
          :y1="y"
          :y2="y"
          style="stroke: var(--ui-line); stroke-width: 1"
        />
      </g>
      <path :d="areaPath" :fill="`url(#${gradientId})`" aria-hidden="true" class="trend-fade" />
      <path
        :d="linePath"
        fill="none"
        aria-hidden="true"
        class="trend-line"
        :style="{
          stroke: 'var(--ui-brand)',
          strokeWidth: 2,
          strokeLinejoin: 'round',
          strokeLinecap: 'round',
          '--trend-length': lineLength,
          strokeDasharray: lineLength,
          strokeDashoffset: 0,
        }"
      />
      <g aria-hidden="true">
        <circle
          v-for="point in coords"
          :key="point.date"
          :cx="point.x"
          :cy="point.y"
          r="2.5"
          class="trend-fade"
          :style="{ fill: 'var(--ui-brand)' }"
        />
        <line
          v-if="activePoint"
          :x1="activePoint.x"
          :x2="activePoint.x"
          :y1="PAD.top"
          :y2="baseline"
          style="stroke: var(--ui-brand); stroke-width: 1; stroke-dasharray: 3 3; opacity: 0.5"
        />
        <circle
          v-if="activePoint"
          :cx="activePoint.x"
          :cy="activePoint.y"
          r="5"
          style="fill: var(--ui-brand); stroke: var(--ui-surface); stroke-width: 2"
        />
        <circle
          v-else-if="lastPoint"
          :cx="lastPoint.x"
          :cy="lastPoint.y"
          r="4"
          style="fill: var(--ui-brand); stroke: var(--ui-surface); stroke-width: 2"
        />
      </g>
    </svg>

    <div
      v-if="activePoint"
      aria-hidden="true"
      data-chart-tooltip
      class="pointer-events-none absolute top-0 z-[1] -translate-x-1/2 rounded-[var(--ui-radius-popover)] border border-line bg-surface px-2 py-1 text-ui-caption whitespace-nowrap text-ink shadow-popover"
      :style="{
        left: `${Math.min(92, Math.max(8, (activePoint.x / W) * 100))}%`,
      }"
    >
      <span class="text-muted">{{ activePoint.label }}</span>
      <span class="ml-1.5 font-semibold tabular-nums">{{ activePoint.count }}</span>
    </div>
    <span class="sr-only" aria-live="polite">
      {{ activePoint ? `${activePoint.label}：${activePoint.count}` : '' }}
    </span>

    <div class="flex w-full justify-between text-ui-caption text-muted" aria-hidden="true">
      <span v-for="label in axisLabels" :key="label">{{ label }}</span>
    </div>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .trend-line {
    animation: trend-draw 350ms var(--ui-ease-emphasized);
  }

  .trend-fade {
    animation: trend-fade 300ms var(--ui-ease-standard);
  }
}

@keyframes trend-draw {
  from {
    stroke-dashoffset: var(--trend-length);
  }
  to {
    stroke-dashoffset: 0;
  }
}

@keyframes trend-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
