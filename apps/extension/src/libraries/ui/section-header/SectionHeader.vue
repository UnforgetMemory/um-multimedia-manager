<script setup lang="ts">
import type { FunctionalComponent, SVGAttributes } from 'vue';

defineProps<{
  title: string;
  icon?: FunctionalComponent<SVGAttributes>;
}>();
</script>

<template vapor>
  <!-- 与 web-ui 区块标题同源：ink 标题 + brand 图标。 -->
  <div class="flex items-center gap-2">
    <component v-if="icon" :is="icon" class="size-5 text-brand" aria-hidden="true" />
    <h3 class="m-0 text-ui-title font-semibold text-ink">{{ title }}</h3>
  </div>
</template>
