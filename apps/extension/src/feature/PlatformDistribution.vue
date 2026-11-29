<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { UiButton } from '@umm/web-ui';
import { PLATFORM_HUES } from '@/feature/composables/use-platform-meta';

type PlatformInfo = {
  provider: string;
  count: number;
  types: { label: string; count: number }[];
};

const props = defineProps<{
  platformStats: PlatformInfo[];
  selectedProvider: string;
  selectedType: string;
}>();

const emit = defineEmits<{ select: [selection: { provider: string; type: string }] }>();

const { t } = useI18n();

/**
 * 色相 + 主题亮度令牌（浅/深各一套，绘制时由 CSS var 解析）：
 * 平台标题用色相作为“品牌色”，类型条按同一色相分档，不再使用字母徽标/彩色小 chip。
 */
function hueFor(provider: string): number {
  return PLATFORM_HUES[provider] ?? 0;
}

function hueColor(hue: number): string {
  return `hsl(${hue} 55% var(--umm-bar-platform-l, 45%))`;
}

function typeColor(hue: number, index: number): string {
  const pct = Math.max(28, 78 - index * 14);
  return `color-mix(in oklab, ${hueColor(hue)} ${pct}%, var(--ui-surface))`;
}

function labelFor(provider: string): string {
  return t(`platform.${provider}`, provider) as string;
}

function typeLabel(label: string): string {
  return t(`stats.${label}`, label) as string;
}

function typePercent(count: number, total: number): string {
  return `${Math.max(0, Math.round((count / Math.max(1, total)) * 100))}%`;
}
</script>

<template vapor>
  <ol
    class="m-0 list-none divide-y divide-line p-0"
    role="list"
    :aria-label="t('stats.platformRankings')"
  >
    <li
      v-for="(info, rank) in platformStats"
      :key="info.provider"
      data-platform-card
      class="py-2 first:pt-0 last:pb-0"
    >
      <div class="flex min-w-0 items-center gap-3">
        <span class="w-6 shrink-0 text-right text-ui-caption text-muted tabular-nums">
          {{ rank + 1 }}
        </span>
        <h4 class="m-0 min-w-0 flex-1 truncate">
          <UiButton
            variant="ghost"
            size="sm"
            data-platform-title
            class="!h-auto min-h-6 !w-auto !justify-start !rounded-sm !border-0 !bg-transparent !p-0 text-left font-display !text-ui-title-lg !font-bold tracking-tight"
            :class="
              props.selectedProvider === info.provider && !props.selectedType
                ? 'underline decoration-2 underline-offset-4'
                : ''
            "
            :style="{ color: hueColor(hueFor(info.provider)) }"
            :aria-pressed="props.selectedProvider === info.provider && !props.selectedType"
            @click="emit('select', { provider: info.provider, type: '' })"
          >
            {{ labelFor(info.provider) }}
          </UiButton>
        </h4>
        <span class="shrink-0 text-ui-title font-bold text-ink tabular-nums">
          {{ info.count.toLocaleString() }}
        </span>
      </div>
      <div
        class="ml-9 mt-2 flex h-1.5 overflow-hidden rounded-full bg-surface-2"
        role="img"
        :aria-label="t('stats.typeComposition', { platform: labelFor(info.provider) })"
      >
        <span
          v-for="(typeInfo, index) in info.types"
          :key="typeInfo.label"
          class="h-full"
          :style="{
            width: typePercent(typeInfo.count, info.count),
            backgroundColor: typeColor(hueFor(info.provider), index),
          }"
        />
      </div>
      <ul class="ml-7 mt-1 flex list-none flex-wrap gap-x-1 gap-y-1 p-0">
        <li v-for="(typeInfo, index) in info.types" :key="typeInfo.label">
          <UiButton
            variant="ghost"
            size="sm"
            class="!h-auto min-h-6 !gap-1 !rounded-full !border-0 !px-2 !py-0 !font-normal !text-ui-caption text-ink-soft transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none"
            :class="
              props.selectedProvider === info.provider && props.selectedType === typeInfo.label
                ? 'bg-surface-2 !text-ink'
                : ''
            "
            :aria-pressed="
              props.selectedProvider === info.provider && props.selectedType === typeInfo.label
            "
            @click="emit('select', { provider: info.provider, type: typeInfo.label })"
          >
            <span
              class="size-1.5 shrink-0 rounded-full"
              :style="{ backgroundColor: typeColor(hueFor(info.provider), index) }"
              aria-hidden="true"
            />
            <span>{{ typeLabel(typeInfo.label) }}</span>
            <span class="tabular-nums">{{ typeInfo.count }}</span>
          </UiButton>
        </li>
      </ul>
    </li>
  </ol>
</template>
