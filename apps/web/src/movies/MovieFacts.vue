<script setup lang="ts">
/**
 * 详情抽屉的「查看模式」只读事实区：年份/片长/类型、简介与短评、平台链接、数据来源。
 * 从 MovieDetail 抽出（尺寸门禁 ≤600 行），纯展示、无本地状态：
 * 输入只有 entry（lines = 当前条目的 media 快照 + 平台链接）。
 */
import { computed } from 'vue';
import { useI18n } from '../i18n';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { UiChip, UiIcon } from '@umm/web-ui';
import TvSeriesBrowser from './TvSeriesBrowser.vue';
import {
  kindHasRuntime,
  kindIcon,
  kindLabelKey,
  kindRuntimeSuffixKey,
} from './media-kind-presentation';

const props = defineProps<{
  entry: MediaEntryResponse;
  initialSeasonIndex?: number | null;
  initialEpisodeNumber?: number | null;
  /** 季/集浏览器重挂载键（补全到位后 +1，让内部导航对齐新数据）。 */
  browserKey?: number;
}>();

const emit = defineEmits<{
  setEpisode: [seasonIndex: number, episodeNumber: number, watched: boolean];
  setSeason: [seasonIndex: number, watched: boolean];
  routeChange: [change: { seasonIndex?: number; episodeNumber?: number }];
}>();

function onRouteChange(change: { seasonIndex?: number; episodeNumber?: number }): void {
  emit('routeChange', change);
}

const { t } = useI18n();

const media = computed(() => props.entry.media);
const factGenres = computed(() => media.value.genres.join('、'));
const kindIconName = computed(() => kindIcon(media.value.kind));
const provenance = computed(() => {
  const sources = media.value.sources ?? {};
  return Object.entries(sources).map(([field, stamp]) => ({
    field,
    manual: stamp.manual === true,
    source: stamp.source,
  }));
});
</script>

<template>
  <TvSeriesBrowser
    v-if="media.kind === 'tv' && (media.seasons ?? []).length > 0"
    :key="props.browserKey ?? 0"
    :seasons="media.seasons ?? []"
    :initial-season-index="props.initialSeasonIndex ?? null"
    :initial-episode-number="props.initialEpisodeNumber ?? null"
    @route-change="onRouteChange"
    @set-episode="
      (seasonIndex, episodeNumber, watched) =>
        emit('setEpisode', seasonIndex, episodeNumber, watched)
    "
    @set-season="(seasonIndex, watched) => emit('setSeason', seasonIndex, watched)"
  />

  <section class="mv-section">
    <h3>{{ t('mv.detail.facts') }}</h3>
    <dl class="mv-facts">
      <div>
        <dt>{{ t('mv.detail.kind') }}</dt>
        <dd class="mv-kind-fact">
          <UiIcon :name="kindIconName" :size="14" />
          {{ t(kindLabelKey(media.kind)) }}
        </dd>
      </div>
      <div v-if="media.year">
        <dt>{{ t('mv.detail.year') }}</dt>
        <dd>{{ media.year }}</dd>
      </div>
      <div v-if="kindHasRuntime(media.kind) && media.runtime">
        <dt>
          {{ media.kind === 'tv' ? t('mv.detail.runtime.tv') : t('mv.detail.runtime') }}
        </dt>
        <dd>{{ media.runtime }} {{ t(kindRuntimeSuffixKey(media.kind)) }}</dd>
      </div>
      <div v-if="factGenres">
        <dt>
          {{
            media.kind === 'music'
              ? t('mv.detail.genres.music')
              : media.kind === 'book'
                ? t('mv.detail.genres.book')
                : t('mv.detail.genres')
          }}
        </dt>
        <dd>{{ factGenres }}</dd>
      </div>
    </dl>
    <p v-if="media.summary" class="mv-summary">{{ media.summary }}</p>
    <p v-if="media.comment" class="mv-summary">
      <em>{{ t('mv.detail.myComment') }}</em
      >：{{ media.comment }}
    </p>
  </section>

  <section class="mv-section">
    <h3>{{ t('mv.detail.links') }}</h3>
    <div class="mv-links">
      <div v-for="link in entry.links" :key="`${link.platform}:${link.providerId}`" class="link">
        <span class="platform">{{ link.platform }}</span>
        <span class="key">{{ link.storeKey ?? link.providerId }}</span>
      </div>
      <span v-if="entry.links.length === 0" style="color: var(--ui-muted)">
        {{ t('mv.detail.noLinks') }}
      </span>
    </div>
  </section>

  <section v-if="provenance.length > 0" class="mv-section">
    <h3>{{ t('mv.detail.provenance') }}</h3>
    <div class="mv-provenance">
      <UiChip v-for="p in provenance" :key="p.field" :interactive="false" :dot="false" size="sm">
        {{ p.field }} · {{ p.manual ? t('mv.detail.manual') : p.source }}
      </UiChip>
    </div>
  </section>
</template>
