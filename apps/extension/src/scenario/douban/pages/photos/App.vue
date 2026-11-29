<script setup lang="ts">
import UiIconButton from '@umm/web-ui/icon-button';
import UiButton from '@umm/web-ui/button';
import { safeHrefOpt } from '@/libraries/utils/safe-url';
import { computed, ref, onMounted, onUnmounted } from 'vue';
import { UmmPageLayout } from '@/scenario/douban/components/umm-page-layout';
import { UmmImageWrapper } from '@/scenario/douban/components/umm-image-wrapper';
import { ASPECT_RATIO } from '@/scenario/douban/shared/media-formats';
import { t } from '../../shared/legacy-bridge';
import type { PhotosPageData, PhotoItem } from './photos-data';

const props = defineProps<{ data: PhotosPageData }>();
const d = props.data;

const aspectRatio = computed(() => (d.photoType === 'R' ? ASPECT_RATIO.POSTER : ASPECT_RATIO.WIDE));

// Gallery state
const galleryOpen = ref(false);
const galleryIndex = ref(0);
const galleryZoom = ref(1);
const galleryPanX = ref(0);
const galleryPanY = ref(0);
const isDragging = ref(false);
const imageSize = ref('');
let dragStartX = 0;
let dragStartY = 0;
let panStartX = 0;
let panStartY = 0;

const currentPhoto = computed<PhotoItem | null>(() =>
  galleryOpen.value ? (d.photos[galleryIndex.value] ?? null) : null,
);

const photoCount = computed(() => d.photos.length);

function onImgLoad(e: Event): void {
  const img = e.target as HTMLImageElement;
  imageSize.value = `${img.naturalWidth} × ${img.naturalHeight}`;
}

function openGallery(index: number): void {
  galleryIndex.value = index;
  galleryZoom.value = 1;
  galleryPanX.value = 0;
  galleryPanY.value = 0;
  imageSize.value = '';
  galleryOpen.value = true;
}

function closeGallery(): void {
  galleryOpen.value = false;
}

function prevPhoto(): void {
  if (galleryIndex.value > 0) {
    galleryIndex.value--;
    resetZoom();
    imageSize.value = '';
  }
}

function nextPhoto(): void {
  if (galleryIndex.value < photoCount.value - 1) {
    galleryIndex.value++;
    resetZoom();
    imageSize.value = '';
  }
}

function resetZoom(): void {
  galleryZoom.value = 1;
  galleryPanX.value = 0;
  galleryPanY.value = 0;
}

function onWheel(e: WheelEvent): void {
  if (!galleryOpen.value) return;
  e.preventDefault();
  const delta = e.deltaY > 0 ? -0.15 : 0.15;
  galleryZoom.value = Math.max(1, Math.min(4, galleryZoom.value + delta));
  // Clamp pan so image doesn't drift off-screen when zooming out
  clampPan();
}

function onMouseDown(e: MouseEvent): void {
  if (!galleryOpen.value || galleryZoom.value <= 1) return;
  isDragging.value = true;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  panStartX = galleryPanX.value;
  panStartY = galleryPanY.value;
}

function onMouseMove(e: MouseEvent): void {
  if (!isDragging.value) return;
  galleryPanX.value = panStartX + (e.clientX - dragStartX) * 0.4;
  galleryPanY.value = panStartY + (e.clientY - dragStartY) * 0.4;
}

function onMouseUp(): void {
  isDragging.value = false;
}

function onKeyDown(e: KeyboardEvent): void {
  if (!galleryOpen.value) return;
  if (e.key === 'Escape') closeGallery();
  if (e.key === 'ArrowLeft') prevPhoto();
  if (e.key === 'ArrowRight') nextPhoto();
}

function clampPan(): void {
  const maxPan = (galleryZoom.value - 1) * 200;
  galleryPanX.value = Math.max(-maxPan, Math.min(maxPan, galleryPanX.value));
  galleryPanY.value = Math.max(-maxPan, Math.min(maxPan, galleryPanY.value));
}

function safeExternalHref(url?: string): string | undefined {
  const href = safeHrefOpt(url);
  return href && href !== '#' ? href : undefined;
}

function galleryButtonLabel(photo: PhotoItem, index: number): string {
  const label = `${t('neodb.btn_open')} ${t('douban.photos.photo')}`;
  return photo.caption ? `${label}: ${photo.caption}` : `${label} ${index + 1}`;
}

function downloadPhoto(photo: PhotoItem): void {
  const ext = photo.src.split('.').pop()?.split('?')[0] || 'jpg';
  // Callback form: promise form would leave an uncaught rejection when the
  // background receiver is unavailable ("Could not establish connection").
  chrome.runtime.sendMessage(
    {
      type: 'DOWNLOAD_FILE',
      payload: { url: photo.src, filename: `${photo.id}.${ext}` },
    },
    () => {
      if (chrome.runtime.lastError) {
        console.warn('[UMM] Download message failed:', chrome.runtime.lastError.message);
      }
    },
  );
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('mousemove', onMouseMove);
});
</script>

<template vapor>
  <UmmPageLayout type="movie">
    <div class="umm-photos-root">
      <!-- Header -->
      <div class="umm-photos-header">
        <h1 class="umm-photos-title">{{ d.title }}</h1>
        <span class="umm-photos-count">{{
          t('douban.photos.count', { count: d.pageInfo.totalCount })
        }}</span>

        <div class="umm-photos-nav">
          <a
            :href="safeHrefOpt(d.pageInfo.prevUrl)"
            class="umm-nav-btn"
            :class="{ 'umm-nav-btn--disabled': !d.pageInfo.prevUrl }"
            :aria-disabled="!d.pageInfo.prevUrl ? 'true' : undefined"
            >{{ t('douban.photos.prev') }}</a
          >
          <span class="umm-nav-page">{{
            t('douban.photos.page_info', {
              current: d.pageInfo.currentPage,
              total: d.pageInfo.totalPages,
            })
          }}</span>
          <a
            :href="safeHrefOpt(d.pageInfo.nextUrl)"
            class="umm-nav-btn"
            :class="{ 'umm-nav-btn--disabled': !d.pageInfo.nextUrl }"
            :aria-disabled="!d.pageInfo.nextUrl ? 'true' : undefined"
            >{{ t('douban.photos.next') }}</a
          >
        </div>
      </div>

      <!-- Photo grid -->
      <div class="umm-photo-section">
        <div v-if="d.filterTabs.length" class="umm-photo-filters">
          <a
            v-for="tab in d.filterTabs"
            :key="tab.label"
            :href="safeHrefOpt(tab.url)"
            class="umm-filter-tab"
            style="text-decoration: none"
            :class="{ 'umm-filter-tab--active': tab.isCurrent }"
            :aria-current="tab.isCurrent ? 'page' : undefined"
            >{{ tab.label }}</a
          >
        </div>

        <div v-if="d.subFilters.length" class="umm-photo-subfilters">
          <a
            v-for="tab in d.subFilters"
            :key="tab.label"
            :href="safeHrefOpt(tab.url)"
            class="umm-filter-tab umm-filter-tab--sub"
            style="text-decoration: none"
            >{{ tab.label }}</a
          >
        </div>

        <div v-if="d.photos.length === 0" class="umm-photo-empty">
          {{ t('douban.photos.empty') }}
        </div>
        <div
          v-else
          class="umm-photo-grid"
          :class="'umm-photo-grid--' + (d.photoType === 'R' ? 'poster' : 'stills')"
        >
          <div
            v-for="(photo, i) in d.photos"
            :key="photo.id"
            class="umm-photo-card"
            :style="{ position: 'relative' }"
          >
            <div class="umm-photo-cover">
              <UmmImageWrapper
                :src="photo.src"
                :alt="photo.caption || t('douban.photos.photo')"
                :aspect-ratio="aspectRatio"
              />
            </div>
            <div v-if="photo.caption" class="umm-photo-caption">{{ photo.caption }}</div>
            <UiButton
              type="button"
              variant="ghost"
              class="umm-photo-gallery-trigger"
              :aria-label="galleryButtonLabel(photo, i)"
              :style="{
                position: 'absolute',
                inset: '0',
                width: '100%',
                height: '100%',
                padding: '0',
                border: '0',
                borderRadius: '0',
                background: 'transparent',
                color: 'transparent',
                zIndex: '1',
              }"
              @click="openGallery(i)"
            />
            <UiIconButton
              type="button"
              :label="t('douban.photos.download')"
              class="umm-dl-btn"
              :title="t('douban.photos.download')"
              @click.stop="downloadPhoto(photo)"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7,10 12,15 17,10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </UiIconButton>
          </div>
        </div>
      </div>

      <!-- Footer pagination -->
      <div class="umm-photo-footer">
        <a
          :href="safeHrefOpt(d.pageInfo.prevUrl)"
          class="umm-nav-btn"
          :class="{ 'umm-nav-btn--disabled': !d.pageInfo.prevUrl }"
          :aria-disabled="!d.pageInfo.prevUrl ? 'true' : undefined"
          >{{ t('douban.photos.prev') }}</a
        >
        <span class="umm-nav-page">{{
          t('douban.photos.page_info', {
            current: d.pageInfo.currentPage,
            total: d.pageInfo.totalPages,
          })
        }}</span>
        <a
          :href="safeHrefOpt(d.pageInfo.nextUrl)"
          class="umm-nav-btn"
          :class="{ 'umm-nav-btn--disabled': !d.pageInfo.nextUrl }"
          :aria-disabled="!d.pageInfo.nextUrl ? 'true' : undefined"
          >{{ t('douban.photos.next') }}</a
        >
      </div>

      <!-- Sidebar navigation buttons (all_photos page) -->
      <div v-if="d.sidebarLinks.length" class="umm-photo-sidebar-btns">
        <a
          v-for="(link, i) in d.sidebarLinks"
          :key="i"
          :href="safeExternalHref(link.href)"
          class="umm-photo-sidebar-btn"
          style="text-decoration: none"
          target="_blank"
          rel="noopener noreferrer"
        >
          &gt; {{ link.text }}
        </a>
      </div>
    </div>

    <!-- Fullscreen gallery overlay -->
    <div
      v-if="galleryOpen"
      class="umm-gallery-overlay"
      @wheel.prevent="onWheel"
      @mousedown="onMouseDown"
      @dblclick="resetZoom"
    >
      <!-- Close button: top-right -->
      <UiIconButton
        class="umm-gallery-close"
        type="submit"
        :label="t('Close')"
        @click="closeGallery"
        >&times;</UiIconButton
      >

      <!-- Download button: top-left -->
      <UiButton
        type="submit"
        class="umm-gallery-dl"
        :title="t('douban.photos.download')"
        @click="currentPhoto && downloadPhoto(currentPhoto)"
      >
        {{ t('douban.photos.download') }}
      </UiButton>

      <!-- Image container -->
      <div class="umm-gallery-stage">
        <!-- Left nav -->
        <UiIconButton
          v-if="galleryIndex > 0"
          class="umm-gallery-nav umm-gallery-nav--prev"
          type="submit"
          :label="t('douban.photos.prev')"
          @click="prevPhoto"
        >
          ‹
        </UiIconButton>

        <div class="umm-gallery-viewport">
          <img
            v-if="currentPhoto"
            :src="currentPhoto.src"
            :alt="currentPhoto.caption || t('douban.photos.photo')"
            class="umm-gallery-img"
            :style="{
              transform: `scale(${galleryZoom}) translate(${galleryPanX}px, ${galleryPanY}px)`,
              cursor: galleryZoom > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default',
            }"
            draggable="false"
            @load="onImgLoad"
          />
        </div>

        <!-- Right nav -->
        <UiIconButton
          v-if="galleryIndex < photoCount - 1"
          class="umm-gallery-nav umm-gallery-nav--next"
          type="submit"
          :label="t('douban.photos.next')"
          @click="nextPhoto"
        >
          ›
        </UiIconButton>
      </div>

      <!-- Bottom bar: res left, zoom center, counter right -->
      <div class="umm-gallery-bottombar">
        <span class="umm-gallery-res">{{ imageSize }}</span>
        <div class="umm-gallery-btm-center">
          <div v-if="galleryZoom > 1" class="umm-gallery-zoom-badge">
            {{ galleryZoom.toFixed(1) }}x
          </div>
        </div>
        <span class="umm-gallery-counter">
          <Transition name="counter-num" mode="out-in">
            <span :key="galleryIndex" class="umm-gallery-counter-num">{{ galleryIndex + 1 }}</span>
          </Transition>
          <span class="umm-gallery-counter-total"> / {{ photoCount }}</span>
        </span>
      </div>
    </div>
  </UmmPageLayout>
</template>
