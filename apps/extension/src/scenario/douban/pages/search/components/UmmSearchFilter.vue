<script setup lang="ts">
/**
 * UmmSearchFilter — search result filter bar with ALL/movie/TV toggle
 * and result count. Uses v-model for filter state.
 *
 * 首个 Shadow DOM 展示原语消费点：筛选页签用 @umm/web-ui 的 UiSegmentedControl
 * （子路径引入，避免整包 .vue 进 douban-main bundle）；挂载时向所在 shadow root
 * 幂等注入 web-ui 样式通道（:root→:host 重宿主 + --ui-* ← --umm-* 主题桥）。
 */
import { computed } from 'vue';
import UiSegmentedControl from '@umm/web-ui/segmented';
import { t } from '../../../shared/legacy-bridge';

export type FilterType = 'all' | 'movie' | 'tv';

interface Props {
  total: number;
  filtered: number;
  query: string;
}

defineProps<Props>();
const modelValue = defineModel<FilterType>('modelValue', { required: true });

const typeOptions = computed(() => [
  { value: 'all', label: t('douban.search.filter_all') },
  { value: 'movie', label: t('douban.search.filter_movie') },
  { value: 'tv', label: t('douban.search.filter_tv') },
]);
</script>

<template vapor>
  <div class="umm-search-hd">
    <div class="umm-search-hd-left">
      <h1 class="umm-search-title">{{ t('douban.search.title') }}</h1>
      <div class="umm-search-type-group">
        <UiSegmentedControl
          :model-value="modelValue"
          :options="typeOptions"
          :aria-label="t('douban.search.title')"
          @update:model-value="(value: string) => (modelValue = value as FilterType)"
        />
      </div>
    </div>
    <span class="umm-search-hd-meta">
      "{{ query }}" · <strong>{{ filtered }}</strong
      ><span v-if="filtered !== total">/{{ total }}</span> {{ t('douban.search.result_suffix') }}
    </span>
  </div>
</template>
