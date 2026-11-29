<script setup lang="ts">
withDefaults(
  defineProps<{
    orientation?: 'horizontal' | 'vertical';
    decorative?: boolean;
  }>(),
  { orientation: 'horizontal', decorative: true },
);
</script>

<template>
  <div
    :class="[
      'shrink-0 border-line',
      orientation === 'horizontal' ? 'w-full border-t' : 'h-full self-stretch border-l',
    ]"
    :role="decorative ? undefined : 'separator'"
    :aria-orientation="decorative ? undefined : orientation"
    :aria-hidden="decorative ? 'true' : undefined"
  />
</template>
