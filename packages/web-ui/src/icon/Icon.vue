<script lang="ts">
/**
 * 公开类型：图标名与尺寸刻度（消费方标注/转发时用）。
 */
export type IconName =
  | 'chevron-down'
  | 'check'
  | 'minus'
  | 'close'
  | 'search'
  | 'search-x'
  | 'warning'
  | 'info'
  | 'film'
  | 'tv'
  | 'music'
  | 'book'
  | 'game'
  | 'product'
  | 'lock';

export type IconSize = 12 | 14 | 16 | 20 | 28;
</script>

<script setup lang="ts">
/**
 * 图标原语：**唯一**允许出现内联 `<svg>` 的地方（守卫 scanRawSvg 强制）。
 *
 * 设计约束（契约第 8 条）：
 * - 单一 24×24 viewBox 一套路径；`stroke="currentColor"` 继承文字色（主题/强制色自动跟随）；
 * - 描边：界面图标 `stroke-width = 2`；≥28px 的**大型装饰图标**用 `1.6`（视觉重量平衡），
 *   由调用方显式传 `:stroke-width="1.6"` —— 不允许第三种厚度散落在业务里；
 * - 尺寸刻度 12 / 14 / 16 / 20 / 28（与字号刻度分开：图标按像素尺寸，不按文字字号）；
 * - 一律 `aria-hidden="true" focusable="false"`：图标是装饰，语义由相邻文案或按钮 `aria-label` 承担。
 */
import { computed } from 'vue';

type Shape =
  | { t: 'path'; d: string }
  | { t: 'circle'; cx: number; cy: number; r: number }
  | { t: 'rect'; x: number; y: number; w: number; h: number; rx?: number };

/** 图标路径表（24×24，线性图标）。新增图标只加在这里。 */
const ICONS: Record<IconName, Shape[]> = {
  'chevron-down': [{ t: 'path', d: 'm6 9 6 6 6-6' }],
  check: [{ t: 'path', d: 'm5 13 4 4 10-10' }],
  minus: [{ t: 'path', d: 'M4 12h16' }],
  close: [
    { t: 'path', d: 'm6 6 12 12' },
    { t: 'path', d: 'M18 6 6 18' },
  ],
  search: [
    { t: 'circle', cx: 11, cy: 11, r: 7 },
    { t: 'path', d: 'm20 20-3.5-3.5' },
  ],
  warning: [
    { t: 'path', d: 'M12 4 2.8 19.2h18.4L12 4Z' },
    { t: 'path', d: 'M12 10v4' },
    { t: 'path', d: 'M12 17h.01' },
  ],
  info: [
    { t: 'circle', cx: 12, cy: 12, r: 9 },
    { t: 'path', d: 'M12 11v5' },
    { t: 'path', d: 'M12 8h.01' },
  ],
  'search-x': [
    { t: 'circle', cx: 11, cy: 11, r: 6.5 },
    { t: 'path', d: 'm16 16 4 4' },
    { t: 'path', d: 'M8.5 11h5' },
  ],
  film: [
    { t: 'rect', x: 3, y: 5, w: 18, h: 14, rx: 2.5 },
    { t: 'path', d: 'M7.5 5v14' },
    { t: 'path', d: 'M16.5 5v14' },
    { t: 'path', d: 'M3 9h4.5' },
    { t: 'path', d: 'M3 15h4.5' },
    { t: 'path', d: 'M16.5 9H21' },
    { t: 'path', d: 'M16.5 15H21' },
  ],
  tv: [
    { t: 'rect', x: 2, y: 7, w: 20, h: 13, rx: 2 },
    { t: 'path', d: 'm17 2-5 5-5-5' },
  ],
  music: [
    { t: 'path', d: 'M9 18V5l12-2v13' },
    { t: 'circle', cx: 6, cy: 18, r: 3 },
    { t: 'circle', cx: 18, cy: 16, r: 3 },
  ],
  book: [
    { t: 'path', d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' },
    { t: 'path', d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z' },
  ],
  game: [
    { t: 'rect', x: 2, y: 8, w: 20, h: 9, rx: 4 },
    { t: 'path', d: 'M6 12h4' },
    { t: 'path', d: 'M8 10v4' },
    { t: 'circle', cx: 16, cy: 11, r: 1 },
    { t: 'circle', cx: 18.5, cy: 13.5, r: 1 },
  ],
  product: [
    { t: 'path', d: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z' },
    { t: 'path', d: 'M3 6h18' },
    { t: 'path', d: 'M16 10a4 4 0 0 1-8 0' },
  ],
  lock: [{ t: 'path', d: 'M7 10V8a5 5 0 0 1 10 0v2m-11 0h12v10H6V10Z' }],
};

const props = withDefaults(
  defineProps<{
    name: IconName;
    /** 像素尺寸刻度（契约第 8 条）：12 / 14 / 16 / 20 / 28。 */
    size?: IconSize;
    /** 描边厚度：默认 2；仅 ≥28px 大型装饰图标允许 1.6。 */
    strokeWidth?: number;
  }>(),
  { size: 16, strokeWidth: 2 },
);

const shapes = computed(() => ICONS[props.name]);
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    class="shrink-0"
  >
    <template v-for="(shape, index) in shapes" :key="index">
      <path v-if="shape.t === 'path'" :d="shape.d" />
      <circle v-else-if="shape.t === 'circle'" :cx="shape.cx" :cy="shape.cy" :r="shape.r" />
      <rect v-else :x="shape.x" :y="shape.y" :width="shape.w" :height="shape.h" :rx="shape.rx" />
    </template>
  </svg>
</template>
