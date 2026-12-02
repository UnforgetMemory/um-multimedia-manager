<script setup lang="ts">
/**
 * 海报卡片（海报墙单元）：poster（坏图回退为标题字牌）+ 状态/锁定角标 +
 * 标题/年份/片长 + 标注行（单行文本标签：圆点+名称，最多 2 个 + 余量计数）。
 *
 * 角标与标签使用 `@umm/web-ui` 的 Badge/Chip（与本库其他页面同一视觉语义）。
 */
import { computed, onMounted, ref } from 'vue';
import { useI18n } from '../i18n';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { UiBadge, UiChip, UiIcon } from '@umm/web-ui';
import { useProductCoverAspect } from './use-product-cover-aspect';
import { seriesProgress } from './tv-seasons';
import {
  kindHasRuntime,
  kindIcon,
  kindRuntimeSuffixKey,
  kindVerb,
} from './media-kind-presentation';

const props = defineProps<{
  entry: MediaEntryResponse;
  /** LCP 候选（海报墙前 4 张）：eager + fetchpriority=high；其余保持 lazy（绝不 lazy+high 混用）。 */
  priority?: boolean;
  /** 首屏外卡片（墙索引 ≥ 12）：content-visibility 延后绘制，降低首屏样式/布局成本。 */
  deferred?: boolean;
}>();
defineEmits<{ open: [] }>();

const { t } = useI18n();

const media = computed(() => props.entry.media);
const shownMarks = computed(() => props.entry.marks.slice(0, 2));
const moreMarks = computed(() => Math.max(0, props.entry.marks.length - 2));
const statusLabel = computed(() =>
  t(`mv.status.${kindVerb(media.value.kind)}.${media.value.status}`),
);
const posterFailed = ref(false);
/*
 * 非 LCP 卡：图片解码完成前透明、完成后淡入（见 movies.css）。
 * priority 卡（首屏前 4 张）直接显示，避免淡入把 LCP 绘制推迟一个过渡时长。
 */
const imgLoaded = ref(props.priority === true);
function onPosterLoad(event: Event): void {
  imgLoaded.value = true;
  onCoverLoad(event);
}
onMounted(() => {
  // 缓存命中时 load 事件可能在监听器挂载前已发生：用 complete 兜底，避免图片永久透明
  const img = posterImg.value;
  if (img?.complete && img.naturalWidth > 0) imgLoaded.value = true;
});
const kindIconName = computed(() => kindIcon(media.value.kind));
const posterImg = ref<HTMLImageElement | null>(null);
const { coverAspect, onCoverLoad } = useProductCoverAspect(media, posterImg);
const runtimeSuffix = computed(() => kindRuntimeSuffixKey(media.value.kind));
const tvMeta = computed(() => {
  if (media.value.kind !== 'tv') return '';
  const progress = seriesProgress(media.value.seasons ?? []);
  const parts: string[] = [];
  if (progress.seasonCount > 0) {
    parts.push(
      t('mv.tv.progressSeasons', {
        watched: progress.watchedSeasons,
        total: progress.seasonCount,
      }),
    );
  }
  if (progress.specialEpisodeCount > 0) {
    parts.push(
      t('mv.tv.progressSpecials', {
        watched: progress.watchedSpecialEpisodes,
        total: progress.specialEpisodeCount,
      }),
    );
  }
  return parts.join(' · ');
});
</script>

<template>
  <button
    class="mv-card"
    :class="{ 'mv-card--deferred': deferred }"
    type="button"
    :data-kind="media.kind"
    :style="{ '--mv-cover-aspect': coverAspect }"
    @click="$emit('open')"
  >
    <span class="poster">
      <img
        v-if="media.posterUrl && !posterFailed"
        ref="posterImg"
        :src="media.posterUrl"
        :alt="media.title ?? ''"
        :loading="priority ? 'eager' : 'lazy'"
        :fetchpriority="priority ? 'high' : undefined"
        decoding="async"
        :data-fade="priority ? 'false' : 'true'"
        :data-loaded="imgLoaded ? 'true' : 'false'"
        @load="onPosterLoad"
        @error="posterFailed = true"
      />
      <span v-else class="fallback">
        <UiIcon class="fallback-icon" :name="kindIconName" :size="28" />
        <span class="fallback-title">{{ media.title ?? t('mv.card.noPoster') }}</span>
      </span>
      <span class="badges">
        <UiBadge class="mv-badge" :status="media.status" :data-status="media.status">
          {{ statusLabel }}
        </UiBadge>
        <UiBadge v-if="media.locked" class="mv-badge mv-badge--lock" :title="t('mv.card.locked')">
          <UiIcon name="lock" :size="12" />
        </UiBadge>
      </span>
    </span>
    <span class="meta">
      <span class="title-row">
        <UiIcon class="kind-icon" :name="kindIconName" :size="12" />
        <span class="title">{{ media.title ?? media.id }}</span>
      </span>
      <span class="sub">
        <span v-if="media.year">{{ media.year }}</span>
        <span v-if="tvMeta" class="tv-meta">{{ tvMeta }}</span>
        <span v-if="kindHasRuntime(media.kind) && media.runtime">
          {{ media.runtime }} {{ t(runtimeSuffix) }}
        </span>
        <span v-if="media.rating > 0" class="rating">★ {{ media.rating }}</span>
      </span>
      <span v-if="entry.marks.length > 0" class="card-marks">
        <UiChip
          v-for="mark in shownMarks"
          :key="mark.id"
          :color="mark.color ?? undefined"
          :interactive="false"
          size="sm"
        >
          {{ mark.name }}
        </UiChip>
        <span v-if="moreMarks > 0" class="more">+{{ moreMarks }}</span>
      </span>
      <span v-else class="card-marks" aria-hidden="true" />
    </span>
  </button>
</template>
