<script setup lang="ts">
/** TV 系列层级浏览：系列完成度 → 季海报墙 / 特别篇海报墙 → 单季集海报墙。 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from '../i18n';
import { UiBadge, UiButton } from '@umm/web-ui';
import type { MediaSeason } from '@umm/contracts/api-media';
import { usePosterFailures } from './use-poster-failures';
import {
  episodesOf,
  isSeasonWatched,
  regularSeasons,
  seasonTotals,
  seriesProgress,
  specialSeasons,
  watchedEpisodeCount,
} from './tv-seasons';

const props = defineProps<{
  seasons: MediaSeason[];
  /** 深链接目标（seasons 数组索引 / 集号）；由外部路由恢复。 */
  initialSeasonIndex?: number | null;
  initialEpisodeNumber?: number | null;
}>();

const emit = defineEmits<{
  setEpisode: [seasonIndex: number, episodeNumber: number, watched: boolean];
  setSeason: [seasonIndex: number, watched: boolean];
  routeChange: [change: { seasonIndex?: number; episodeNumber?: number }];
}>();

const { t } = useI18n();
/** 海报加载失败记忆（坏图回落文字占位，别让用户看浏览器的破损图标）。 */
const posters = usePosterFailures();

const regular = computed(() => regularSeasons(props.seasons));
const specials = computed(() => specialSeasons(props.seasons));
const totals = computed(() => seasonTotals(props.seasons));
const progress = computed(() => seriesProgress(props.seasons));

/** 用索引而非对象引用：父级 PATCH 后 seasons 会换成新数组，索引仍指向同一季。 */
const activeIndex = ref<number | null>(props.initialSeasonIndex ?? null);
const highlightedEpisode = ref<number | null>(props.initialEpisodeNumber ?? null);
const activeSeason = computed(() =>
  activeIndex.value === null ? null : (props.seasons[activeIndex.value] ?? null),
);
const activeEpisodes = computed(() => (activeSeason.value ? episodesOf(activeSeason.value) : []));

const allEpisodesWatched = computed(
  () =>
    activeEpisodes.value.length > 0 &&
    activeEpisodes.value.every((episode) => episode.status === 2),
);

/** 逐集明细已全部看过，但显式季状态仍不是看过（如手动标了未看）→ 提示同步。 */
const showSeasonSync = computed(() => {
  const season = activeSeason.value;
  return Boolean(season && allEpisodesWatched.value && !isSeasonWatched(season));
});

/** 显式季状态为看过，但仍有集未看 → 提示补齐逐集明细。 */
const unwatchedEpisodeCount = computed(
  () => activeEpisodes.value.filter((episode) => episode.status !== 2).length,
);
const showEpisodeGap = computed(() => {
  const season = activeSeason.value;
  return Boolean(
    season &&
    isSeasonWatched(season) &&
    !allEpisodesWatched.value &&
    unwatchedEpisodeCount.value > 0,
  );
});

watch(
  () => props.initialSeasonIndex,
  (value) => {
    activeIndex.value = value ?? null;
  },
);
watch(
  () => props.initialEpisodeNumber,
  (value) => {
    highlightedEpisode.value = value ?? null;
  },
);

/** 深链接集：滚动到并聚焦目标集卡（进入集墙后）。 */
const episodeWall = ref<HTMLElement | null>(null);
async function focusHighlightedEpisode(): Promise<void> {
  const episodeNumber = highlightedEpisode.value;
  if (episodeNumber === null) return;
  await nextTick();
  const target = episodeWall.value?.querySelector<HTMLElement>(`[data-episode="${episodeNumber}"]`);
  if (target) {
    target.scrollIntoView({ block: 'nearest' });
    target.focus({ preventScroll: true });
  }
}
watch([activeIndex, highlightedEpisode], () => void focusHighlightedEpisode());
onMounted(() => void focusHighlightedEpisode());

const activeTitle = computed(() => {
  const season = activeSeason.value;
  if (!season) return '';
  if (season.number === 0) return season.title || t('mv.tv.specialsLabel');
  return season.title || t('mv.tv.seasonLabel', { n: season.number });
});

function seasonLabel(season: MediaSeason): string {
  if (season.number === 0) return season.title || t('mv.tv.specialsLabel');
  return season.title || t('mv.tv.seasonLabel', { n: season.number });
}

function statusLabel(status: number | undefined): string {
  return t(`mv.status.watch.${status ?? 0}`);
}

/** 季徽章：显式 status 优先；否则由逐集完成度派生（全看完=看过，有进度=在看）。 */
function seasonStatusValue(season: MediaSeason): number {
  if (season.status !== undefined) return season.status;
  if (isSeasonWatched(season)) return 2;
  if (watchedEpisodeCount(season) > 0) return 3;
  return 0;
}

function openSeason(season: MediaSeason): void {
  activeIndex.value = props.seasons.indexOf(season);
  highlightedEpisode.value = null;
  emit('routeChange', { seasonIndex: activeIndex.value });
}

function back(): void {
  activeIndex.value = null;
  highlightedEpisode.value = null;
  emit('routeChange', {});
}
</script>

<template>
  <section class="mv-section tv-series">
    <h3>{{ t('mv.tv.title') }}</h3>

    <template v-if="!activeSeason">
      <p class="tv-series-summary">
        <span>
          {{
            t('mv.tv.progressSeasons', {
              watched: progress.watchedSeasons,
              total: progress.seasonCount,
            })
          }}
        </span>
        <span v-if="totals.specialEpisodeCount > 0">
          {{
            t('mv.tv.progressSpecials', {
              watched: progress.watchedSpecialEpisodes,
              total: totals.specialEpisodeCount,
            })
          }}
        </span>
      </p>

      <div v-if="regular.length > 0" class="tv-season-grid" data-season-wall>
        <button
          v-for="season in regular"
          :key="`s${season.number}`"
          type="button"
          class="tv-season-card"
          :data-season="season.number"
          @click="openSeason(season)"
        >
          <span class="tv-season-poster">
            <img
              v-if="season.posterUrl && !posters.failed(season.posterUrl)"
              :src="season.posterUrl"
              :alt="seasonLabel(season)"
              loading="lazy"
              decoding="async"
              @error="posters.markFailed(season.posterUrl)"
            />
            <span v-else class="tv-season-fallback">{{ season.number }}</span>
            <span class="tv-season-badges">
              <UiBadge :status="seasonStatusValue(season)" :data-status="seasonStatusValue(season)">
                {{ statusLabel(seasonStatusValue(season)) }}
              </UiBadge>
            </span>
          </span>
          <span class="tv-season-meta">
            <span class="tv-season-title">{{ seasonLabel(season) }}</span>
            <span class="tv-season-sub">
              {{
                t('mv.tv.watchedEpisodes', {
                  watched: watchedEpisodeCount(season),
                  total: episodesOf(season).length,
                })
              }}
            </span>
          </span>
        </button>
      </div>

      <template v-if="specials.length > 0">
        <h4 class="tv-special-title">{{ t('mv.tv.specialsLabel') }}</h4>
        <div class="tv-season-grid" data-special-wall>
          <button
            v-for="(season, index) in specials"
            :key="`sp${index}`"
            type="button"
            class="tv-season-card"
            data-season-special
            @click="openSeason(season)"
          >
            <span class="tv-season-poster">
              <img
                v-if="season.posterUrl && !posters.failed(season.posterUrl)"
                :src="season.posterUrl"
                :alt="seasonLabel(season)"
                loading="lazy"
                decoding="async"
                @error="posters.markFailed(season.posterUrl)"
              />
              <span v-else class="tv-season-fallback">SP</span>
              <span class="tv-season-badges">
                <UiBadge
                  :status="seasonStatusValue(season)"
                  :data-status="seasonStatusValue(season)"
                >
                  {{ statusLabel(seasonStatusValue(season)) }}
                </UiBadge>
              </span>
            </span>
            <span class="tv-season-meta">
              <span class="tv-season-title">{{ seasonLabel(season) }}</span>
              <span class="tv-season-sub">
                {{
                  t('mv.tv.watchedEpisodes', {
                    watched: watchedEpisodeCount(season),
                    total: episodesOf(season).length,
                  })
                }}
              </span>
            </span>
          </button>
        </div>
      </template>
    </template>

    <template v-else>
      <div class="tv-episode-header">
        <UiButton variant="secondary" size="sm" data-season-back @click="back">
          ← {{ t('mv.tv.back') }}
        </UiButton>
        <strong>{{ activeTitle }}</strong>
        <span class="tv-episode-progress">
          {{
            t('mv.tv.watchedEpisodes', {
              watched: watchedEpisodeCount(activeSeason),
              total: activeEpisodes.length,
            })
          }}
        </span>
        <UiButton
          variant="secondary"
          size="sm"
          data-season-watch-toggle
          @click="
            emit('setSeason', activeIndex ?? 0, !(activeSeason && isSeasonWatched(activeSeason)))
          "
        >
          {{
            activeSeason && isSeasonWatched(activeSeason)
              ? t('mv.tv.unmarkSeason')
              : t('mv.tv.markSeason')
          }}
        </UiButton>
      </div>

      <div v-if="showEpisodeGap" class="tv-episode-sync" data-season-episode-gap>
        <span>{{ t('mv.tv.seasonEpisodeGap', { n: unwatchedEpisodeCount }) }}</span>
        <UiButton variant="secondary" size="sm" @click="emit('setSeason', activeIndex ?? 0, true)">
          {{ t('mv.tv.syncAllEpisodes') }}
        </UiButton>
      </div>

      <div v-if="showSeasonSync" class="tv-episode-sync" data-season-sync-hint>
        <span>{{ t('mv.tv.allEpisodesWatched') }}</span>
        <UiButton variant="secondary" size="sm" @click="emit('setSeason', activeIndex ?? 0, true)">
          {{ t('mv.tv.markSeason') }}
        </UiButton>
      </div>

      <div
        v-if="activeEpisodes.length > 0"
        ref="episodeWall"
        class="tv-episode-grid"
        data-episode-wall
      >
        <button
          v-for="episode in activeEpisodes"
          :key="episode.number"
          type="button"
          class="tv-episode-card"
          :data-episode="episode.number"
          :data-deep-linked="highlightedEpisode === episode.number ? 'true' : undefined"
          :aria-label="
            t('mv.tv.episodeAction', {
              episode: t('mv.tv.episodeLabel', { n: episode.number }),
              title: episode.title || t('mv.tv.episodeLabel', { n: episode.number }),
              action: episode.status === 2 ? t('mv.tv.markUnwatched') : t('mv.tv.markWatched'),
            })
          "
          @click="emit('setEpisode', activeIndex ?? 0, episode.number, episode.status !== 2)"
        >
          <div class="tv-episode-poster">
            <img
              v-if="episode.posterUrl && !posters.failed(episode.posterUrl)"
              :src="episode.posterUrl"
              :alt="episode.title || t('mv.tv.episodeLabel', { n: episode.number })"
              loading="lazy"
              decoding="async"
              @error="posters.markFailed(episode.posterUrl)"
            />
            <span v-else class="tv-episode-fallback">
              {{ t('mv.tv.episodeLabel', { n: episode.number }) }}
            </span>
            <span class="tv-season-badges">
              <UiBadge :status="episode.status ?? 0" :data-status="episode.status ?? 0">
                {{ statusLabel(episode.status) }}
              </UiBadge>
            </span>
          </div>
          <span class="tv-episode-title">
            {{ episode.title || t('mv.tv.episodeLabel', { n: episode.number }) }}
          </span>
        </button>
      </div>
      <p v-else class="tv-series-empty">{{ t('mv.tv.noEpisodes') }}</p>
    </template>
  </section>
</template>
