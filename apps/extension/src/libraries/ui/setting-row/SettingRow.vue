<script setup lang="ts">
/**
 * SettingRow — 设置项行（左：标题 + 说明；右：控件）。
 *
 * 视觉语言对齐 iOS Grouped List：**行本身不画框**，用一条分隔线与上方内容拉开；
 * 旧实现是 `rounded-lg border p-3` 的独立小卡，嵌在 UiCard 里会形成「卡中卡」。
 */
import type { HTMLAttributes } from 'vue';

interface Props {
  label: string;
  description?: string;
  class?: HTMLAttributes['class'];
}

const props = defineProps<Props>();
</script>

<template vapor>
  <div :class="['flex items-center justify-between gap-4 border-t border-line pt-4', props.class]">
    <div class="flex flex-col gap-1">
      <span class="text-ui-body font-semibold text-ink">{{ label }}</span>
      <p v-if="description" class="m-0 text-ui-small text-muted">
        {{ description }}
      </p>
    </div>
    <div class="shrink-0">
      <slot />
    </div>
  </div>
</template>
