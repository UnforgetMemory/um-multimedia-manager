<script setup lang="ts">
/**
 * 轻量柱状图（纯 DOM/CSS；评分分布、星期活跃、周趋势共用）。
 *
 * 交互模型：
 * - 入场：柱子短暂长高；`prefers-reduced-motion` 下保持静态。
 * - 悬停/聚焦：该列抬亮、其余压暗，柱顶浮出数值气泡；离开即复原。
 * - 常驻数值只保留轴标签——每根柱顶都摆数字会让 10 列图变成数字墙（用户反馈：冗余）。
 * 无障碍：整图一个 `role="img"` 摘要；每列可聚焦且自带「标签: 数值」名称，
 * 气泡是纯视觉提示（aria-hidden），避免与可访问名重复播报。
 */
import { computed, ref } from 'vue';

interface BarItem {
  label: string;
  count: number;
  /** 悬停气泡里的附加说明（如百分比），可选。 */
  detail?: string;
}

const props = withDefaults(
  defineProps<{
    items: BarItem[];
    ariaLabel: string;
    color?: string;
  }>(),
  { color: 'var(--ui-brand)' },
);

const maxCount = computed(() => Math.max(1, ...props.items.map((item) => item.count)));
const total = computed(() => props.items.reduce((sum, item) => sum + item.count, 0));

const active = ref<number | null>(null);

function barHeight(count: number): string {
  if (count <= 0) return '0%';
  return `${(count / maxCount.value) * 100}%`;
}

function percentLabel(count: number): string {
  if (total.value === 0) return '0%';
  return `${Math.round((count / total.value) * 100)}%`;
}

function itemDetail(item: BarItem): string {
  return item.detail ?? (total.value > 0 ? percentLabel(item.count) : '');
}
</script>

<template>
  <div
    data-analytics-bars
    class="flex h-44 min-h-44 items-end gap-1.5"
    role="group"
    :aria-label="`${ariaLabel}（共 ${total}）`"
  >
    <div
      v-for="(item, index) in items"
      :key="item.label"
      class="group/bar relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
      :aria-label="`${item.label}: ${item.count}`"
      role="img"
      tabindex="0"
      @mouseenter="active = index"
      @mouseleave="active = null"
      @focus="active = index"
      @blur="active = null"
    >
      <!-- 数值气泡：仅悬停/聚焦时出现，纯视觉（名称已在 aria-label 中） -->
      <div
        v-show="active === index"
        aria-hidden="true"
        data-chart-tooltip
        class="pointer-events-none absolute -top-1 left-1/2 z-[1] -translate-x-1/2 -translate-y-full rounded-[var(--ui-radius-popover)] border border-line bg-surface px-2 py-1 text-ui-caption whitespace-nowrap text-ink shadow-popover motion-reduce:transition-none"
      >
        <span class="font-semibold tabular-nums">{{ item.count }}</span>
        <span v-if="itemDetail(item)" class="ml-1 text-muted">{{ itemDetail(item) }}</span>
      </div>

      <div class="flex w-full flex-1 items-end">
        <div
          class="bar-entrance w-full origin-bottom rounded-t-[4px] transition-opacity duration-[120ms] motion-reduce:transition-none"
          :class="active !== null && active !== index ? 'opacity-45' : 'opacity-100'"
          :style="{
            height: barHeight(item.count),
            backgroundColor: props.color,
            opacity: item.count > 0 ? undefined : 0.18,
          }"
        />
      </div>

      <span
        class="w-full truncate text-center text-ui-caption transition-colors duration-[var(--ui-dur-fast)] motion-reduce:transition-none"
        :class="active === index ? 'text-ink' : 'text-muted'"
      >
        {{ item.label }}
      </span>
    </div>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .bar-entrance {
    animation: bar-grow 300ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }
}

@keyframes bar-grow {
  from {
    transform: scaleY(0.2);
  }
  to {
    transform: scaleY(1);
  }
}
</style>
