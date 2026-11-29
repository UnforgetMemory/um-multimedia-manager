<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AnalyticsRecord, AnalyticsAdultItem } from '@/feature/analytics/dashboard-data';
import { UiDisclosure, UiEmptyState } from '@umm/web-ui';
import PlatformDistribution from '@/feature/PlatformDistribution.vue';

const { t } = useI18n();
const props = defineProps<{
  records: AnalyticsRecord[];
  adultAvItems: AnalyticsAdultItem[];
  selectedPlatform: string;
  selectedType: string;
}>();
const emit = defineEmits<{ select: [selection: { provider: string; type: string }] }>();

interface PlatformStat {
  provider: string;
  count: number;
  types: { label: string; count: number }[];
}

const platformStats = computed<PlatformStat[]>(() => {
  const map: Record<string, PlatformStat> = {};
  for (const r of props.records) {
    const provider: string = r.provider || r.storeName?.replace('_records', '') || 'unknown';
    if (!map[provider]) map[provider] = { provider, count: 0, types: [] };
    map[provider].count++;
    const type = r.type || 'other';
    const existing = map[provider].types.find((t) => t.label === type);
    if (existing) existing.count++;
    else map[provider].types.push({ label: type, count: 1 });
  }
  // Include adult AV items (javdb, sehuatang) in platform distribution
  for (const item of props.adultAvItems) {
    const provider = item.source;
    if (!map[provider]) map[provider] = { provider, count: 0, types: [] };
    map[provider].count++;
    const existing = map[provider].types.find((t) => t.label === 'jav');
    if (existing) existing.count++;
    else map[provider].types.push({ label: 'jav', count: 1 });
  }
  return Object.values(map).sort((a, b) => b.count - a.count);
});
</script>

<template vapor>
  <UiDisclosure :label="t('tab.platformDistribution')" variant="card" content-class="p-5 pt-0">
    <PlatformDistribution
      :platform-stats="platformStats"
      :selected-provider="props.selectedPlatform"
      :selected-type="props.selectedType"
      @select="emit('select', $event)"
    />
    <UiEmptyState v-if="platformStats.length === 0" compact :title="t('common.noData')" />
  </UiDisclosure>
</template>
