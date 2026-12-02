<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export interface NavItem {
  value: string;
  label: string;
}
</script>

<script setup lang="ts">
/**
 * 顶栏视图切换导航（胶囊组）：`<nav>` + 按钮 + `aria-current="page"`。
 * 键盘采用 roving tabindex：整组只占一个 Tab 位；←/→ 循环移动焦点、Home/End 跳首尾；
 * 方向键**不激活**，Enter/Space 由原生按钮 click 激活。
 * 消费方无 preflight：显式 `[font-family:inherit]`、`border-0`、`bg-*`。
 */
import { computed, nextTick, ref, watch } from 'vue';

const model = defineModel<string>({ default: '' });

const props = withDefaults(
  defineProps<{
    items: NavItem[];
    label?: string;
    itemDataKey?: string;
    size?: 'sm' | 'md';
  }>(),
  { label: '', itemDataKey: '', size: 'md' },
);

const nav = ref<HTMLElement | null>(null);

const activeIndex = computed(() => {
  const index = props.items.findIndex((item) => item.value === model.value);
  return index >= 0 ? index : 0;
});

/** roving tabindex 的当前焦点项；外部改 v-model 时同步回选中项。 */
const focusIndex = ref(activeIndex.value);
watch(activeIndex, (index) => {
  focusIndex.value = index;
});

const safeFocusIndex = computed(() => {
  const last = Math.max(0, props.items.length - 1);
  return Math.min(Math.max(focusIndex.value, 0), last);
});

function focusItem(index: number): void {
  focusIndex.value = index;
  void nextTick(() => {
    nav.value?.querySelectorAll<HTMLButtonElement>('button')[index]?.focus();
  });
}

function onKeydown(event: KeyboardEvent): void {
  const count = props.items.length;
  if (count === 0) return;
  const current = safeFocusIndex.value;
  let next = current;
  if (event.key === 'ArrowLeft') next = (current - 1 + count) % count;
  else if (event.key === 'ArrowRight') next = (current + 1) % count;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else return;
  event.preventDefault();
  focusItem(next);
}

/** `itemDataKey='view'` → 每个按钮 `data-view="<value>"`；未设置则不渲染 data 属性。 */
function dataAttrs(value: string): Record<string, string> {
  return props.itemDataKey ? { [`data-${props.itemDataKey}`]: value } : {};
}

const SIZE: Record<'sm' | 'md', string> = {
  sm: 'h-6 px-3 text-ui-small',
  md: 'h-7 px-3.5 text-ui-body-sm',
};

const rootClass = computed(() => [
  'inline-flex w-fit gap-0.5 self-start rounded-full border border-line-strong bg-surface [font-family:inherit] shadow-[var(--ui-track)]',
  props.size === 'sm' ? 'h-[var(--ui-control-sm)] p-[2px]' : 'h-[var(--ui-control-md)] p-[3px]',
]);
</script>

<template>
  <nav ref="nav" :aria-label="label || undefined" :class="rootClass" @keydown="onKeydown">
    <button
      v-for="(item, index) in items"
      :key="item.value"
      type="button"
      v-bind="dataAttrs(item.value)"
      :aria-current="item.value === model ? 'page' : undefined"
      :tabindex="index === safeFocusIndex ? 0 : -1"
      class="shrink-0 cursor-pointer rounded-full border-0 whitespace-nowrap [font-family:inherit] transition-[background-color,color,box-shadow] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      :class="[
        SIZE[size],
        item.value === model
          ? 'bg-ink font-semibold text-page shadow-[var(--ui-raised)]'
          : 'bg-transparent text-ink-soft hover:bg-surface-2 hover:text-ink',
      ]"
      @click="model = item.value"
    >
      {{ item.label }}
    </button>
  </nav>
</template>
