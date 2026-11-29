<script setup lang="ts">
/**
 * 环形构成图（纯 SVG；状态/类型/平台占比）。
 *
 * 交互模型：
 * - 入场：每段沿环扫出（stroke-dasharray 从 0 到目标，按段错峰）；reduced-motion 直接落定。
 * - 悬停/聚焦图例：对应弧加粗、其余压暗，**圆心切换为该段的数值与占比**——
 *   用圆心承担"读数"，图例里就不再重复「数量 · 百分比」两遍（用户反馈：冗余）。
 * - 图例按钮可键盘聚焦（focus = 高亮，blur = 复原），每项自带完整可访问名。
 */
import { computed, ref } from 'vue';
import UiButton from '@umm/web-ui/button';
import { formatPercent } from '../dashboard-data';

interface DonutSegment {
  key: string;
  label: string;
  count: number;
  /** CSS 颜色值（例如 `var(--ui-success)`），保证双主题动态。 */
  color: string;
}

const props = withDefaults(
  defineProps<{
    segments: DonutSegment[];
    /** 静止时圆心主值（建议传最大占比，而不是重复总量）。 */
    centerValue: string;
    centerLabel: string;
    /** 中心值的讲解（如「最大占比」），供读屏使用。 */
    centerHint?: string;
    ariaLabel: string;
    /** row：宽卡横向环 + 双列图例；stack：窄卡纵向。 */
    layout?: 'stack' | 'row';
    selectedKey?: string;
    selectable?: boolean;
  }>(),
  { layout: 'stack', centerHint: '', selectable: false },
);

const emit = defineEmits<{ select: [key: string] }>();

const R = 46;
const CIRCUMFERENCE = 2 * Math.PI * R;
const total = computed(() => props.segments.reduce((sum, segment) => sum + segment.count, 0));
const visible = computed(() => props.segments.filter((segment) => segment.count > 0));

const activeKey = ref<string | null>(null);
const highlightedKey = computed(
  () => activeKey.value ?? (props.selectable ? props.selectedKey || null : null),
);

const arcs = computed(() => {
  let offset = 0;
  return visible.value.map((segment) => {
    const ratio = total.value === 0 ? 0 : segment.count / total.value;
    const length = ratio * CIRCUMFERENCE;
    const arc = {
      ...segment,
      ratio,
      dashArray: `${length} ${CIRCUMFERENCE - length}`,
      dashOffset: -offset,
    };
    offset += length;
    return arc;
  });
});

const activeSegment = computed(
  () => visible.value.find((segment) => segment.key === highlightedKey.value) ?? null,
);

const centerPrimary = computed(() =>
  activeSegment.value ? String(activeSegment.value.count) : props.centerValue,
);
const centerCaption = computed(() =>
  activeSegment.value ? activeSegment.value.label : props.centerLabel,
);

function percentLabel(count: number): string {
  if (total.value === 0) return '0%';
  return formatPercent(count / total.value);
}

function setActive(key: string | null): void {
  activeKey.value = key;
}
</script>

<template>
  <div
    data-analytics-donut
    class="flex h-full w-full gap-3"
    :class="layout === 'row' ? 'flex-row items-center' : 'flex-col items-center'"
  >
    <div class="relative h-36 w-36 shrink-0">
      <svg
        viewBox="0 0 120 120"
        class="donut-entrance h-full w-full"
        role="img"
        :aria-label="ariaLabel"
      >
        <g transform="rotate(-90 60 60)" aria-hidden="true">
          <circle
            cx="60"
            cy="60"
            :r="R"
            fill="none"
            stroke-width="14"
            style="stroke: var(--ui-line)"
            opacity="0.55"
          />
          <circle
            v-for="arc in arcs"
            :key="arc.key"
            cx="60"
            cy="60"
            :r="R"
            fill="none"
            :stroke-width="highlightedKey === arc.key ? 17.5 : 14"
            stroke-linecap="butt"
            :stroke-dasharray="arc.dashArray"
            :stroke-dashoffset="arc.dashOffset"
            class="transition-[stroke-width,opacity] duration-[150ms] ease-[var(--ui-ease-standard)] motion-reduce:transition-none"
            :style="{
              stroke: arc.color,
              opacity: highlightedKey === null || highlightedKey === arc.key ? 1 : 0.3,
            }"
            @mouseenter="setActive(arc.key)"
            @mouseleave="setActive(null)"
          />
        </g>
      </svg>
      <div
        class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-4 text-center"
      >
        <span class="text-ui-title-lg font-bold text-ink tabular-nums">{{ centerPrimary }}</span>
        <span class="text-ui-caption leading-tight text-muted">{{ centerCaption }}</span>
        <span v-if="activeSegment" class="text-ui-caption text-muted tabular-nums">
          {{ percentLabel(activeSegment.count) }}
        </span>
      </div>
      <span v-if="centerHint" class="sr-only">{{ centerHint }}</span>
    </div>

    <ul
      class="m-0 flex w-full list-none gap-x-4 gap-y-1 p-0"
      :class="layout === 'row' ? 'grid flex-1 grid-cols-1 sm:grid-cols-2' : 'flex-col'"
    >
      <li v-for="segment in visible" :key="segment.key" class="min-w-0">
        <!-- Keep the compact legend geometry and flex children despite UiButton's slot wrapper. -->
        <UiButton
          type="button"
          variant="ghost"
          size="sm"
          class="flex w-full items-center justify-between gap-2 rounded-[6px] border-0 bg-transparent px-1 py-0.5 text-left text-ui-small transition-colors duration-[var(--ui-dur-fast)] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none h-auto! w-full! flex! justify-between! gap-2! rounded-[6px]! border-0! bg-transparent! px-1! py-0.5! text-left! font-normal! text-ui-small! [&>span]:contents"
          :class="[
            selectable ? 'cursor-pointer!' : 'cursor-default!',
            highlightedKey === segment.key ? 'bg-surface-2' : '',
          ]"
          :aria-label="`${segment.label}: ${segment.count}（${percentLabel(segment.count)}）`"
          :aria-pressed="selectable ? selectedKey === segment.key : undefined"
          @mouseenter="setActive(segment.key)"
          @mouseleave="setActive(null)"
          @click="selectable && emit('select', segment.key)"
          @focus="setActive(segment.key)"
          @blur="setActive(null)"
        >
          <span class="flex min-w-0 items-center gap-1.5">
            <span
              class="size-2 shrink-0 rounded-full"
              :style="{ backgroundColor: segment.color }"
              aria-hidden="true"
            />
            <span
              class="truncate text-ink-soft"
              :class="highlightedKey === segment.key ? 'text-ink' : ''"
            >
              {{ segment.label }}
            </span>
          </span>
          <span class="shrink-0 text-muted tabular-nums">{{ segment.count }}</span>
        </UiButton>
      </li>
      <li v-if="total === 0" class="text-ui-caption text-muted">—</li>
    </ul>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .donut-entrance {
    animation: donut-enter 300ms ease-out;
  }
}

@keyframes donut-enter {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
