<script lang="ts">
export type Accent =
  | 'brand'
  | 'violet'
  | 'rose'
  | 'amber'
  | 'gold'
  | 'teal'
  | 'blue'
  | 'green'
  | 'red';
</script>

<script setup lang="ts">
import { UiCard, UiCardContent, UiSkeleton } from '@umm/web-ui';
import type { FunctionalComponent, SVGAttributes } from 'vue';

/**
 * 统计卡：统一到 web-ui 的卡片语言（surface/line/card 阴影 + brand-soft 图标底），
 * 不再使用旧的冷色分类强调色 —— `accent` 仅保留 API 兼容（颜色不再随分类变化）。
 */
const props = defineProps<{
  icon: FunctionalComponent<SVGAttributes>;
  label: string;
  value: number;
  loading?: boolean;
  accent?: Accent;
}>();
</script>

<template vapor>
  <UiCard class="p-2 text-center">
    <UiCardContent class="p-0">
      <span class="mx-auto mb-1 flex size-7 items-center justify-center rounded-full bg-brand-soft">
        <component :is="props.icon" class="size-4 text-brand" aria-hidden="true" />
      </span>
      <div class="h-6">
        <UiSkeleton v-if="loading" class="mx-auto" width="60%" height="1.25rem" />
        <div v-else class="text-ui-title-lg font-semibold tracking-tight text-ink tabular-nums">
          {{ value.toLocaleString() }}
        </div>
      </div>
      <div class="text-ui-caption text-muted">{{ label }}</div>
    </UiCardContent>
  </UiCard>
</template>
