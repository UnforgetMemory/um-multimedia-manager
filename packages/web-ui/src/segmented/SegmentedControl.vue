<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export interface SegmentOption {
  value: string;
  label: string;
  disabled?: boolean;
}
</script>

<script setup lang="ts">
/**
 * 分段控件（胶囊组）：单选语义。
 * 选中态由**滑块**承载（单一元素在选项间滑动），而不是给每个按钮切背景——
 * 切换时位移与宽度同时过渡，视觉连续；禁用项不响应点击、不残留 hover。
 *
 * 几何与 UiNav 同源（36px 高、3px 内边距、line-strong 描边 + inset track），
 * 区别只在语义色：分段代表「状态筛选」→ brand；导航代表「当前位置」→ ink。
 */
import { computed, ref } from 'vue';
import { useMeasuredElement } from '../composables/use-measured-element';

const model = defineModel<string>({ default: '' });

const props = withDefaults(
  defineProps<{
    options: SegmentOption[];
    ariaLabel?: string;
    block?: boolean;
    disabled?: boolean;
  }>(),
  { ariaLabel: '', block: false, disabled: false },
);

const group = ref<HTMLElement | null>(null);
const thumb = ref({ x: 3, y: 3, width: 0, height: 28, ready: false });

const activeIndex = computed(() => props.options.findIndex((item) => item.value === model.value));

function measure(): void {
  const box = group.value;
  const active = box?.querySelectorAll<HTMLElement>('button')[activeIndex.value];
  if (!box || !active) return;
  // 绝对定位的包含块是「padding box」，因此要扣掉容器边框，坐标才与 top/left:0 对齐。
  const boxRect = box.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const style = getComputedStyle(box);
  const borderX = Number.parseFloat(style.borderLeftWidth) || 0;
  const borderY = Number.parseFloat(style.borderTopWidth) || 0;
  thumb.value = {
    x: activeRect.left - boxRect.left - borderX,
    y: activeRect.top - boxRect.top - borderY,
    width: activeRect.width,
    height: activeRect.height,
    ready: true,
  };
}

useMeasuredElement(() => group.value, measure, {
  watchSources: () => [activeIndex.value, props.options.length],
});

function isDisabled(option: SegmentOption): boolean {
  return props.disabled || option.disabled === true;
}

function select(option: SegmentOption): void {
  if (isDisabled(option)) return;
  model.value = option.value;
}
</script>

<template>
  <div
    ref="group"
    role="group"
    :aria-label="ariaLabel || undefined"
    class="relative inline-flex h-[var(--ui-control-md)] gap-0.5 rounded-full border border-line-strong bg-surface p-[3px] shadow-[var(--ui-track)]"
    :class="block ? 'flex w-full' : ''"
  >
    <span
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 rounded-full bg-brand-solid shadow-[var(--ui-raised)] transition-[transform,width,opacity] duration-[var(--ui-dur-base)] ease-[var(--ui-ease-emphasized)]"
      :style="{
        width: `${thumb.width}px`,
        height: `${thumb.height}px`,
        transform: `translate(${thumb.x}px, ${thumb.y}px)`,
        opacity: thumb.ready && activeIndex >= 0 ? 1 : 0,
      }"
    />
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="relative z-[1] h-7 shrink-0 cursor-pointer rounded-full border-0 bg-transparent px-3 text-ui-small whitespace-nowrap active:opacity-70 transition-[color,opacity] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] [font-family:inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
      :class="[
        model === option.value
          ? 'font-semibold text-brand-solid-ink'
          : 'text-ink-soft hover:bg-surface-2/70 hover:text-ink',
        block ? 'flex-1' : '',
      ]"
      :aria-pressed="model === option.value"
      :disabled="isDisabled(option)"
      @click="select(option)"
    >
      {{ option.label }}
    </button>
  </div>
</template>
