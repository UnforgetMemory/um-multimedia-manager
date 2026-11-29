<script setup lang="ts">
/**
 * PlatformSearchForm — RatingTab / LinkedTab 共用搜索表单。
 *
 * 视觉与控件统一到 @umm/web-ui：UiField / UiSelect / UiInput，外层为 web-ui 卡面语言；
 * 业务契约（v-model 四字段、平台切换禁用 domain、jav source 条件渲染）保持不变。
 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Domain } from '@/libraries/config';
import { UiCard, UiField, UiInput, UiSelect } from '@umm/web-ui';

interface Option {
  value: string;
  labelKey: string;
}

const props = defineProps<{
  platform: string;
  domain: Domain;
  javSource: string;
  search: string;
  platformOptions: readonly Option[];
  javSourceOptions: readonly Option[];
  searchPlaceholder?: string;
  searchDescription?: string;
  inputLabel?: string;
}>();

const emit = defineEmits<{
  'update:platform': [value: string];
  'update:domain': [value: Domain];
  'update:javSource': [value: string];
  'update:search': [value: string];
}>();

const { t } = useI18n();

const platformSelectOptions = computed(() =>
  props.platformOptions.map((option) => ({ value: option.value, label: t(option.labelKey) })),
);

const domainSelectOptions = computed(() => [
  { value: 'movie', label: t('stats.movie') },
  { value: 'tv', label: t('stats.tv') },
  { value: 'video', label: t('stats.video') },
  { value: 'music', label: t('stats.music') },
  { value: 'book', label: t('stats.book') },
  { value: 'game', label: t('stats.game') },
]);

const javSourceSelectOptions = computed(() =>
  props.javSourceOptions.map((option) => ({ value: option.value, label: t(option.labelKey) })),
);

const searchLabel = computed(
  () =>
    props.inputLabel ||
    (props.platform === 'jav_ids' ? t('platform.jav') : t('common.search') + ' ID / URL'),
);
</script>

<template vapor>
  <UiCard class="flex flex-col gap-4 p-5">
    <UiField :label="t('common.selectPlatform')">
      <UiSelect
        :model-value="platform"
        :options="platformSelectOptions"
        :aria-label="t('common.selectPlatform')"
        @update:model-value="(value: string) => emit('update:platform', value)"
      />
    </UiField>

    <UiField :label="t('common.mediaType')">
      <UiSelect
        :model-value="domain"
        :options="domainSelectOptions"
        :disabled="platform === 'jav_ids'"
        :aria-label="t('common.mediaType')"
        @update:model-value="(value: string) => emit('update:domain', value as Domain)"
      />
    </UiField>

    <UiField v-if="platform === 'jav_ids'" :label="t('common.source')">
      <UiSelect
        :model-value="javSource"
        :options="javSourceSelectOptions"
        :aria-label="t('common.source')"
        @update:model-value="(value: string) => emit('update:javSource', value)"
      />
    </UiField>

    <UiField :label="searchLabel" :hint="searchDescription">
      <UiInput
        :model-value="search"
        :placeholder="
          searchPlaceholder || (platform === 'jav_ids' ? 'FC2-PPV-1234567' : '35401245 / URL')
        "
        :aria-label="searchLabel"
        @update:model-value="(value: string) => emit('update:search', value)"
      />
    </UiField>
  </UiCard>
</template>
