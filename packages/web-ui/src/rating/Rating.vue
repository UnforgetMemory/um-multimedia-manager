<script setup lang="ts">
/**
 * 评分原语（0–N 星）：根节点 `role="slider"` 单焦点，星只做**视觉**（span + aria-hidden），
 * 不嵌套任何交互元素 —— 之前用 <button> 包裹会触发 ARIA 的 nested-interactive（axe serious）：
 * slider 是「单一值」控件，内部不该再有可交互子节点。鼠标命中由容器按 x 坐标换算成星号。
 * 实心 ★ / 空心 ☆ **按形状**区分已评与未评：只用颜色的话，强制色模式会把两者都强制成同一色，
 * 评分值就不可见了（实测）；`data-filled` 供探针断言。
 * 读屏/键盘只需一次 Tab；评分是标量，故用 slider 而非 10 个 radio/button。
 * 键盘 ←/↓ −1、→/↑ +1、Home 0、End max、PageUp +2、PageDown −2；点击第 n 颗 = n，
 * `clearable`（默认 true）时点击当前值归 0；hover 只做预览高亮，不改 model。
 */
import { computed, ref } from 'vue';

const model = defineModel<number>({ default: 0 });

const props = withDefaults(
  defineProps<{
    max?: number;
    step?: number;
    label: string;
    disabled?: boolean;
    clearable?: boolean;
    size?: 'sm' | 'md';
    showValue?: boolean;
    valueText?: string;
  }>(),
  {
    max: 10,
    step: 1,
    disabled: false,
    clearable: true,
    size: 'md',
    showValue: true,
    valueText: '',
  },
);

const maxValue = computed(() => Math.max(1, Math.floor(props.max)));
const stepValue = computed(() => Math.max(1, Math.floor(props.step)));
/** 星数 = max / step（如 10 分 × 2 分/星 = 5 颗星，保持既有观感）。 */
const starCount = computed(() => Math.max(1, Math.round(maxValue.value / stepValue.value)));
const current = computed(() => Math.min(Math.max(model.value, 0), maxValue.value));
const stars = computed(() =>
  Array.from({ length: starCount.value }, (_, index) => (index + 1) * stepValue.value),
);

/** hover 第 n 颗时预览 ≤n 全亮；0 表示未 hover，回落到 model。 */
const hoverIndex = ref(0);
const starsRow = ref<HTMLElement | null>(null);

/** 把鼠标 x 坐标换算成「第几颗星的分数」：星星均分容器宽度。 */
function starValueAt(event: MouseEvent): number | null {
  const row = starsRow.value;
  if (!row || stars.value.length === 0) return null;
  const rect = row.getBoundingClientRect();
  if (rect.width <= 0) return null;
  const relative = Math.min(Math.max(event.clientX - rect.left, 0), rect.width - 0.001);
  const index = Math.floor(relative / (rect.width / stars.value.length));
  return stars.value[Math.min(index, stars.value.length - 1)] ?? null;
}

function onStarsClick(event: MouseEvent): void {
  const value = starValueAt(event);
  if (value !== null) select(value);
}

function onStarsMove(event: MouseEvent): void {
  if (props.disabled) return;
  const value = starValueAt(event);
  hoverIndex.value = value ?? 0;
}
const activeValue = computed(() => (hoverIndex.value > 0 ? hoverIndex.value : current.value));

function select(value: number): void {
  if (props.disabled) return;
  model.value = props.clearable && value === current.value ? 0 : value;
}

function onKeydown(event: KeyboardEvent): void {
  if (props.disabled) return;
  let next: number;
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      next = current.value - stepValue.value;
      break;
    case 'ArrowRight':
    case 'ArrowUp':
      next = current.value + stepValue.value;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = maxValue.value;
      break;
    case 'PageUp':
      next = current.value + stepValue.value * 2;
      break;
    case 'PageDown':
      next = current.value - stepValue.value * 2;
      break;
    default:
      return;
  }
  event.preventDefault();
  model.value = Math.min(Math.max(next, 0), maxValue.value);
}

const rootClass = computed(() => [
  'inline-flex select-none items-center gap-2 [font-family:inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
  props.disabled ? 'pointer-events-none opacity-50' : 'cursor-pointer',
]);

const starClass = computed(() => [
  'border-0 bg-transparent p-0 leading-none [font-family:inherit] transition-[color,transform,scale] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] hover:scale-110 active:scale-95 focus:outline-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100',
  // 星形字形也走角色刻度（ADR-048）：字面量 15/17px 不在 iOS 刻度上，而且会在 1080p+
  // 停止缩放——大屏正文 20px 时星星还是 17px，视觉上会“缩水”。
  props.size === 'sm' ? 'text-ui-body' : 'text-ui-title',
]);
</script>

<template>
  <div
    role="slider"
    tabindex="0"
    :aria-valuemin="0"
    :aria-valuemax="maxValue"
    :aria-valuenow="current"
    :aria-valuetext="valueText || `${current} / ${maxValue}`"
    :aria-label="label"
    :aria-disabled="disabled || undefined"
    :class="rootClass"
    @keydown="onKeydown"
    @mouseleave="hoverIndex = 0"
  >
    <span
      ref="starsRow"
      class="inline-flex cursor-pointer select-none items-center"
      aria-hidden="true"
      @mousedown.prevent
      @click="onStarsClick"
      @mousemove="onStarsMove"
    >
      <span
        v-for="n in stars"
        :key="n"
        :data-star="n"
        :data-filled="n <= activeValue ? 'true' : 'false'"
        :class="[starClass, n <= activeValue ? 'text-star' : 'text-control-line']"
      >
        {{ n <= activeValue ? '★' : '☆' }}
      </span>
    </span>
    <span v-if="showValue" class="text-ui-body-sm text-muted tabular-nums">
      {{ valueText || `${current} / ${maxValue}` }}
    </span>
  </div>
</template>
