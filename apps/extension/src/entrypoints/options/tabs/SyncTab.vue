<script setup lang="ts">
import { computed, ref, defineAsyncComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { UiCard, UiSegmentedControl, UiSkeleton } from '@umm/web-ui';
import SectionContainer from '@/libraries/ui/section-container/SectionContainer.vue';

const { t } = useI18n();
const activeSubTab = ref('webdav');

const WebDAVTab = defineAsyncComponent(() => import('./sync/WebDAVTab.vue'));
const ImportExportTab = defineAsyncComponent(() => import('./sync/ImportExportTab.vue'));
const LocalMirrorTab = defineAsyncComponent(() => import('./sync/LocalMirrorTab.vue'));

/** 子页签：@umm/web-ui UiSegmentedControl（label 随语言响应式；文案 key 保持原语义）。 */
const subTabs = computed(() => [
  { value: 'webdav', label: 'WebDAV' },
  { value: 'import-export', label: t('tab.importExport') as string },
  { value: 'local-mirror', label: t('mirror.title') as string },
]);
</script>

<template vapor>
  <SectionContainer class="mx-auto w-full max-w-2xl 4xl:max-w-3xl 6xl:max-w-4xl">
    <UiSegmentedControl
      class="self-start"
      :model-value="activeSubTab"
      :options="subTabs"
      @update:model-value="(value: string) => (activeSubTab = value)"
    />

    <Suspense>
      <WebDAVTab v-if="activeSubTab === 'webdav'" />
      <ImportExportTab v-else-if="activeSubTab === 'import-export'" />
      <LocalMirrorTab v-else-if="activeSubTab === 'local-mirror'" />
      <template #fallback>
        <UiCard class="p-5">
          <UiSkeleton :lines="4" height="1rem" />
        </UiCard>
      </template>
    </Suspense>
  </SectionContainer>
</template>
