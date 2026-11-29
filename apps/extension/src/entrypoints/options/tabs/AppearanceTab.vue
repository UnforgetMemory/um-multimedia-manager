<script setup lang="ts">
import { computed } from 'vue';
import { useThemeStore } from '@/store/theme';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { Globe } from '@/libraries/ui/icons';
import { LOCALE_OPTIONS, persistLocale } from '@/libraries/plugins/i18n';
import type { Locale } from '@/libraries/locales';
import SectionContainer from '@/libraries/ui/section-container/SectionContainer.vue';
import SectionHeader from '@/libraries/ui/section-header/SectionHeader.vue';
import { UiCard, UiCardContent, UiCardHeader, UiSegmentedControl } from '@umm/web-ui';

const { t, locale } = useI18n();
const themeStore = useThemeStore();
const { theme } = storeToRefs(themeStore);

/** 主题/语言选择器：@umm/web-ui UiSegmentedControl（图标方案待图标策略裁决后补）。 */
const themeOptions = computed(() => [
  { value: 'light', label: t('appearance.light') },
  { value: 'dark', label: t('appearance.dark') },
  { value: 'auto', label: t('appearance.system') },
]);

const localeOptions = computed(() =>
  LOCALE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
);

function setLocale(value: Locale) {
  locale.value = value;
  persistLocale(value);
}
</script>

<template vapor>
  <SectionContainer class="mx-auto w-full max-w-2xl 4xl:max-w-3xl 6xl:max-w-4xl">
    <!-- Theme -->
    <UiCard>
      <UiCardHeader class="pb-3">
        <SectionHeader :title="t('appearance.theme')" />
      </UiCardHeader>
      <UiCardContent>
        <UiSegmentedControl
          :model-value="theme"
          :options="themeOptions"
          :aria-label="t('appearance.theme')"
          @update:model-value="(value: string) => (theme = value as 'light' | 'dark' | 'auto')"
        />
      </UiCardContent>
    </UiCard>

    <!-- Language -->
    <UiCard>
      <UiCardHeader class="pb-3">
        <SectionHeader :title="t('appearance.language')">
          <template #icon>
            <Globe class="w-5 h-5" />
          </template>
        </SectionHeader>
      </UiCardHeader>
      <UiCardContent>
        <UiSegmentedControl
          :model-value="locale"
          :options="localeOptions"
          :aria-label="t('appearance.language')"
          @update:model-value="(value: string) => setLocale(value as Locale)"
        />
      </UiCardContent>
    </UiCard>
  </SectionContainer>
</template>
