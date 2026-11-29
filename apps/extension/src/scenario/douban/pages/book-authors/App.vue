<script setup lang="ts">
import UiEmptyState from '@umm/web-ui/empty';
import { UmmPageLayout } from '@/scenario/douban/components/umm-page-layout';
import { t } from '../../shared/legacy-bridge';
import type { BookAuthorsData } from './types';
import UmmPaginator from '@/scenario/douban/components/UmmPaginator.vue';
import UmmUserBar from '@/scenario/douban/components/UmmUserBar.vue';
import { usePaginator } from '../../shared/composables/use-paginator';

const props = defineProps<{
  data: BookAuthorsData;
}>();

const { currentPage, totalPages, onPageChange } = usePaginator(
  () => props.data.pageLinks,
  () => props.data.prevPageUrl,
  () => props.data.nextPageUrl,
);
</script>

<template vapor>
  <UmmPageLayout type="book">
    <div class="umm-authors-root">
      <UmmUserBar
        :avatar-url="data.avatarUrl"
        :display-name="data.displayName"
        :user-id="data.userId"
        :nav-links="data.navLinks"
      />

      <!-- Title -->
      <div class="umm-titlebar">
        <h1 class="umm-titlebar-label">{{ t('douban.bp.authors') }}</h1>
        <span class="umm-titlebar-count">{{
          t('douban.count.people', { count: data.total.toLocaleString() })
        }}</span>
      </div>

      <!-- Grid -->
      <div v-if="data.items.length > 0" class="umm-authors-grid">
        <a
          v-for="item in data.items"
          :key="item.url"
          :href="item.url"
          class="umm-authors-card"
          target="_blank"
        >
          <div class="umm-authors-photo" :style="{ backgroundImage: `url(${item.photoUrl})` }" />
          <div class="umm-authors-body">
            <span class="umm-authors-name">{{ item.name }}</span>
            <span v-if="item.roles" class="umm-authors-roles">{{ item.roles }}</span>
            <div v-if="item.works.length > 0" class="umm-authors-works">
              <span v-for="(w, i) in item.works.slice(0, 3)" :key="w.url"
                >{{ w.title }}{{ i < Math.min(item.works.length, 3) - 1 ? ' / ' : '' }}</span
              >
            </div>
          </div>
        </a>
      </div>
      <UiEmptyState data-empty-root :title="t('douban.empty.content')" />

      <!-- Paginator -->
      <UmmPaginator
        :current-page="currentPage"
        :total-pages="totalPages"
        @page-change="onPageChange"
      />
    </div>
  </UmmPageLayout>
</template>
