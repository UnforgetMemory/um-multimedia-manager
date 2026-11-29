<script setup lang="ts">
import UiButton from '@umm/web-ui/button';
import { ref, computed, onMounted } from 'vue';
import { UmmImageWrapper } from '@/scenario/douban/components/umm-image-wrapper';
import { UmmPageLayout } from '@/scenario/douban/components/umm-page-layout';
import { UmmInterestBar } from '@/scenario/douban/components/umm-interest-bar';
import { UmmRecSection } from '@/scenario/douban/components/umm-rec-section';
import { ASPECT_RATIO } from '@/scenario/douban/shared/media-formats';
import {
  metaToChips,
  ratingBarWidth,
  starClass as starClassFn,
  openLink,
  handleInterestSave,
} from '@/scenario/douban/shared/detail-ui';
import { useInterest } from '@/scenario/douban/pages/detail/composables/use-interest';
import { syncNeoDBOnLoad } from '@/scenario/douban/pages/detail/composables/use-cross-platform-sync';
import { useRecordRefresh } from '@/scenario/douban/shared/composables/use-record-refresh';
import { Store } from '@/engine/database';
import { t } from '../../shared/legacy-bridge';
import type { StoreRecord } from '@/types';
import type { GameDetailData } from './game-detail-data';

const props = defineProps<{
  data: GameDetailData;
  recordMap?: Map<string, StoreRecord>;
}>();
const d = props.data;

// Seeded from the mount-time read: `syncNeoDBOnLoad` below only acts on a
// record that already exists, and without a seed it never saw one.
const record = ref<{ status: number; rating: number } | null>(
  d.record ? { status: d.record.status, rating: d.record.rating } : null,
);

// Live refresh: replace the former 3s polling loop with the background
// `record:updated` broadcast (ADR-015, unified via useRecordRefresh).
useRecordRefresh(
  () => props.data.identity,
  (r) => {
    record.value = r;
  },
);

const interested = useInterest(
  () => d.identity.providerId,
  d.initialStatus === 1
    ? 'wish'
    : d.initialStatus === 3
      ? 'do'
      : d.initialStatus === 2
        ? 'collect'
        : null,
  d.initialRating,
  '/j/ilmen/thing',
);

async function onInterestSave(
  interest: 'wish' | 'do' | 'collect',
  stars: number,
  tags: string,
  comment: string,
) {
  await handleInterestSave(
    {
      interested,
      identity: {
        platform: 'douban',
        type: 'game',
        providerId: d.identity.providerId,
        url: window.location.href,
      },
      setRecord: (r) => {
        record.value = r;
      },
    },
    interest,
    stars,
    tags,
    comment,
  );
}

onMounted(() => {
  interested.fetchInterest().then(() => {
    // Fallback: if API didn't return comment, use DOM-extracted value
    if (!interested.currentComment.value && d.collectionComment) {
      interested.currentComment.value = d.collectionComment;
    }
    if (interested.interestStatus.value === 'collect') {
      import('@/entrypoints/content/neodb-push').then(({ injectNeoDBPushButtons: inject }) => {
        Store.dbGet('douban_records', `${d.identity.type}::${d.identity.providerId}`).then(
          (rec) => {
            inject(
              {
                platform: 'douban',
                type: d.identity.type,
                providerId: d.identity.providerId,
                url: window.location.href,
              },
              rec,
            );
          },
        );
      });
    }
    // Companion NeoDB sync check for existing watched records
    const identity = {
      platform: 'douban' as const,
      type: 'game',
      providerId: d.identity.providerId,
      url: window.location.href,
    };
    syncNeoDBOnLoad(identity, record.value).catch((e) =>
      console.warn('[UMM] NeoDB on-load check failed:', e),
    );
  });
});

const starClass = computed(() => starClassFn(d.bigstarNum));
</script>

<template vapor>
  <UmmPageLayout type="game">
    <div class="umm-detail-root">
      <div class="umm-detail-grid">
        <div class="umm-detail-title-block">
          <div class="umm-detail-title-row">
            <h1 class="umm-detail-title">{{ d.title }}</h1>
          </div>
          <div id="umm-interest-actions">
            <UmmInterestBar
              :status="
                interested.interestStatus.value === 'wish'
                  ? 1
                  : interested.interestStatus.value === 'do'
                    ? 3
                    : interested.interestStatus.value === 'collect'
                      ? 2
                      : 0
              "
              :rating="interested.currentRating.value"
              :myTags="interested.myTags.value"
              :savedTags="interested.savedTags.value"
              :comment="interested.currentComment.value"
              :hasDo="true"
              :loading="interested.loading.value"
              :error="interested.error.value"
              type="game"
              @save="onInterestSave"
            />
            <div v-if="interested.currentComment.value" class="umm-my-comment">
              <span class="umm-my-comment-label">{{ t('douban.my_comment') }}</span>
              <span class="umm-my-comment-text">{{ interested.currentComment.value }}</span>
            </div>
          </div>
        </div>

        <div class="umm-detail-left">
          <div v-if="d.posterSrc" class="umm-poster">
            <UmmImageWrapper
              :src="d.posterSrc"
              :alt="d.title"
              :aspect-ratio="ASPECT_RATIO.POSTER"
              eager
            />
          </div>
          <div v-if="d.ratingNum" class="umm-rating-card">
            <div class="umm-rating-score-section">
              <span class="umm-rating-score">{{ d.ratingNum }}</span>
              <div class="umm-rating-meta">
                <span class="umm-rating-stars">
                  <span v-if="starClass" :class="starClass"></span>
                </span>
                <span v-if="d.ratingPeople" class="umm-rating-people">{{
                  t('douban.rating_people', { count: d.ratingPeople })
                }}</span>
              </div>
            </div>
            <div v-if="d.ratingBars.length" class="umm-rating-bars">
              <div v-for="(bar, i) in d.ratingBars" :key="i" class="umm-bar-row">
                <span class="umm-bar-label"
                  >{{ bar.label.replace(/星/g, '') }}{{ t('douban.star_suffix') }}</span
                >
                <div class="umm-bar-track">
                  <div class="umm-bar-fill" :style="{ width: ratingBarWidth(bar.pct) }"></div>
                </div>
                <span class="umm-bar-pct">{{ bar.pct }}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="umm-detail-body">
          <div v-if="d.metaRows.length" class="umm-meta-card">
            <div v-for="(row, i) in d.metaRows" :key="i" class="umm-meta-row">
              <span class="umm-meta-label">{{ row.label }}</span>
              <span class="umm-meta-value" v-html="metaToChips(row.html)"></span>
            </div>
          </div>

          <div v-if="d.synopsisHtml" class="umm-synopsis-card">
            <h3 class="umm-synopsis-heading">{{ t('douban.gd.synopsis') }}</h3>
            <div class="umm-synopsis-text" v-html="d.synopsisHtml"></div>
          </div>

          <div class="umm-actions">
            <div id="umm-neodb-actions"></div>
            <UiButton type="submit" class="umm-dl-trigger">{{
              t('douban.gd.add_doulist')
            }}</UiButton>
          </div>
        </div>
      </div>

      <div v-if="d.galleryItems.length" class="umm-photo-card">
        <h3 class="umm-photo-heading">{{ t('douban.gd.media') }}</h3>
        <div class="umm-photo-grid">
          <a
            v-for="(item, i) in d.galleryItems"
            :key="i"
            :href="item.link"
            target="_blank"
            rel="noopener noreferrer"
            class="umm-photo-item"
            @click.prevent="openLink(item.link)"
          >
            <UmmImageWrapper
              :src="item.src"
              :alt="item.title || ''"
              :aspect-ratio="ASPECT_RATIO.WIDE"
            />
            <span v-if="item.isVideo" class="umm-photo-badge"
              >▶ {{ item.tag || t('douban.trailer_word') }}</span
            >
            <span v-if="!item.isVideo" class="umm-photo-badge">{{ t('douban.image_word') }}</span>
          </a>
        </div>
      </div>

      <UmmRecSection
        :items="d.recItems"
        media-type="game"
        record-prefix="game"
        :heading="t('douban.rec.heading')"
        :show-score="false"
        :record-map="recordMap"
      />

      <div v-if="d.shortComments.length" class="umm-comment-card">
        <h3 class="umm-comment-heading">{{ t('douban.top_comments') }}</h3>
        <div class="umm-comment-list">
          <div v-for="(c, i) in d.shortComments" :key="i" class="umm-comment-item">
            <div class="umm-comment-meta">
              <a
                v-if="c.userLink"
                :href="c.userLink"
                target="_blank"
                rel="noopener noreferrer"
                class="umm-comment-user"
                >{{ c.user }}</a
              >
              <span v-else class="umm-comment-user">{{ c.user }}</span>
              <span class="umm-comment-stars">
                <span
                  v-for="s in 5"
                  :key="s"
                  class="umm-comment-star"
                  :class="{ 'umm-comment-star--on': s <= c.rating }"
                  >★</span
                >
              </span>
              <span v-if="c.platform" class="umm-comment-platform">{{ c.platform }}</span>
              <span v-if="c.votes > 0" class="umm-comment-up">{{
                t('douban.useful', { count: c.votes })
              }}</span>
            </div>
            <p class="umm-comment-text">{{ c.content }}</p>
            <span class="umm-comment-time">{{ c.time }}</span>
          </div>
        </div>
      </div>
    </div>
  </UmmPageLayout>
</template>
