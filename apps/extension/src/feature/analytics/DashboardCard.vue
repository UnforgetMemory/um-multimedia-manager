<script setup lang="ts">
import { UiCard } from '@umm/web-ui';
/**
 * 仪表台卡片交互壳：hover 浮起 + 可选中框选 + 键盘焦点反馈。
 *
 * 为什么做“可选卡”而不是只做 hover：用户要求卡片有“与视线垂直”的交互反馈（浮起/框选）。
 * 卡片本身没有导航语义，因此用 `role=button` + `aria-pressed` 表达“选中强调状态”，
 * Enter/Space 与点击等价，键盘用户可获得 focus-visible 描边。
 */

const props = withDefaults(
  defineProps<{
    selected?: boolean;
    interactive?: boolean;
  }>(),
  { selected: false, interactive: true },
);

const emit = defineEmits<{ toggle: [] }>();

function onClick(): void {
  if (props.interactive) emit('toggle');
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.interactive) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    emit('toggle');
  }
}
</script>

<template>
  <UiCard
    data-dashboard-card
    :role="interactive ? 'button' : undefined"
    :tabindex="interactive ? 0 : undefined"
    :aria-pressed="interactive ? selected : undefined"
    class="relative flex h-full flex-col outline-none transition-[transform,box-shadow,border-color,background-color] duration-[var(--ui-dur-base)] ease-[var(--ui-ease-standard)]"
    :class="[
      interactive
        ? 'cursor-pointer hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-card-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'
        : '',
      selected ? 'border-brand bg-brand-soft/25 ring-2 ring-brand/25' : '',
    ]"
    @click="onClick"
    @keydown="onKeydown"
  >
    <slot />
  </UiCard>
</template>
