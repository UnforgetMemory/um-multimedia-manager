<script setup lang="ts">
defineProps<{
  gap?: string;
}>();
</script>

<template vapor>
  <div class="flex flex-col gap-[var(--umm-section-gap)]">
    <slot />
  </div>
</template>
