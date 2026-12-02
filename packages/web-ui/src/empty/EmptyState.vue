<script setup lang="ts">
/**
 * 空态占位：标题 + 提示 + 可选操作插槽；用于「无数据 / 无匹配」。
 * `compact`：嵌在卡片/折叠面板内的区域级空态，纵向留白减半（py-20 → py-8）。
 */
withDefaults(defineProps<{ title: string; hint?: string; compact?: boolean }>(), {
  hint: '',
  compact: false,
});
</script>

<template>
  <div class="px-6 text-center text-muted" :class="compact ? 'py-8' : 'py-20'">
    <div v-if="$slots.icon" class="mb-4 flex justify-center" aria-hidden="true">
      <slot name="icon" />
    </div>
    <div class="mb-2 font-display text-ui-title-lg text-ink" data-ui-empty-title>{{ title }}</div>
    <div v-if="hint" class="text-ui-body" data-ui-empty-hint>{{ hint }}</div>
    <div v-if="$slots.action" class="mt-4" data-ui-empty-action><slot name="action" /></div>
  </div>
</template>
