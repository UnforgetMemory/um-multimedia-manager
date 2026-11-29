<script setup lang="ts">
/**
 * 详情页「剧照 / 相册」区块 —— 从 detail/App.vue 抽出（原文件超 size:check 600 行上限）。
 *
 * 单一根节点：仍是 `.umm-photo-card`，因此 `.umm-detail-root` 的 flex gap 布局不变。
 * 纯展示：链接一律走 `openLink` + `safeHrefOpt`，与详情页其余外链同一策略。
 */
import { ASPECT_RATIO } from '@/scenario/douban/shared/media-formats';
import { t } from '@/scenario/douban/shared/legacy-bridge';
import { openLink } from '@/scenario/douban/shared/detail-ui';
import { safeHrefOpt } from '@/libraries/utils/safe-url';
import { UmmImageWrapper } from '@/scenario/douban/components/umm-image-wrapper';
import type { PhotoItem } from '../types';

defineProps<{
  providerId: string;
  photoItems: PhotoItem[];
  photoCount: string;
  trailerCount: string;
}>();
</script>

<template vapor>
  <div v-if="photoItems.length" class="umm-photo-card">
    <h3 class="umm-photo-heading">
      {{ t('douban.stills_word') }}
      <span class="umm-section-link"
        >(
        <a
          v-if="trailerCount"
          :href="safeHrefOpt(`/subject/${providerId}/trailer#trailer`)"
          target="_blank"
          rel="noopener noreferrer"
          style="cursor: pointer"
          @click.prevent="openLink(`/subject/${providerId}/trailer#trailer`)"
          >{{ t('douban.trailers_count', { count: trailerCount }) }}</a
        >
        <template v-if="trailerCount && photoCount">&nbsp;|&nbsp;</template>
        <a
          v-if="photoCount"
          :href="safeHrefOpt(`/subject/${providerId}/all_photos`)"
          target="_blank"
          rel="noopener noreferrer"
          style="cursor: pointer"
          @click.prevent="openLink(`/subject/${providerId}/all_photos`)"
          >{{ t('douban.photos_count', { count: photoCount }) }}</a
        >
        )</span
      >
    </h3>
    <div class="umm-photo-grid">
      <a
        v-for="(p, i) in photoItems"
        :key="i"
        :href="safeHrefOpt(p.link)"
        target="_blank"
        rel="noopener noreferrer"
        class="umm-photo-item"
        @click.prevent="openLink(p.link)"
      >
        <UmmImageWrapper
          :src="p.src"
          :alt="p.isVideo ? t('douban.trailer_word') : t('douban.stills_word')"
          :aspect-ratio="ASPECT_RATIO.WIDE"
        />
        <span v-if="p.isVideo" class="umm-photo-badge">{{ t('douban.trailer_word') }}</span>
      </a>
    </div>
  </div>
</template>
