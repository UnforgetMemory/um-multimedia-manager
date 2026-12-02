<script setup lang="ts">
/**
 * 键帽（快捷键说明/帮助浮层用）：语言中立——内容完全由消费方插槽传入。
 * 尺寸：sm=20px（正文内联）、md=28px（列表/帮助对话框行）。
 */
import { computed } from 'vue';

const props = withDefaults(defineProps<{ size?: 'sm' | 'md' }>(), { size: 'sm' });

const classes = computed(() => [
  'inline-flex items-center justify-center rounded-[var(--ui-radius-control)] border border-line bg-surface font-mono text-ink',
  props.size === 'md' ? 'h-7 min-w-7 px-2 text-ui-body-sm' : 'h-5 min-w-5 px-1.5 text-ui-caption',
]);
</script>

<template>
  <kbd :class="classes"><slot /></kbd>
</template>
