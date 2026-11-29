<script setup lang="ts">
/** 剧集季/特别篇编辑：行内编辑季号/名称/集数；特别篇固定 number=0。 */
import { computed, nextTick, ref } from 'vue';
import { useI18n } from '../i18n';
import { UiButton, UiInput, UiSelect } from '@umm/web-ui';
import type { MediaSeason } from '@umm/contracts/api-media';
import { MEDIA_SEASONS_MAX_BYTES } from '@umm/contracts/media-seasons-limits';
import {
  prunedSeasonState,
  readSeasonState,
  seasonKey,
  writeSeasonState,
  type SeasonKeyedState,
} from './tv-season-ui-state';
import {
  duplicateSeasonNumbers,
  episodesOf,
  hasSeasonStatusConflict,
  isSeasonsPayloadTooLarge,
  nextSeasonNumber,
  seasonsPayloadBytes,
} from './tv-seasons';

const model = defineModel<MediaSeason[]>({ required: true });

const { t } = useI18n();

/** 季级状态（0..3）手动设置；与逐集派生状态并存，显式状态优先。 */
const statusOptions = computed(() =>
  [0, 1, 2, 3].map((value) => ({
    value: String(value),
    label: t(`mv.status.watch.${value}`),
  })),
);

/** 输入冲突时保留原值并给出内联提示（保存前就阻止非法季号）。 */
const duplicateAttempt = ref('');
/** 被拒绝的输入必须强制重挂季号输入，否则 DOM 会保留用户刚键入的重复值。 */
const resetKey = ref(0);
const duplicateSeasonList = computed(() => duplicateSeasonNumbers(model.value));
const seasonError = computed(
  () =>
    duplicateAttempt.value ||
    (duplicateSeasonList.value.length > 0 ? t('mv.tv.duplicateSeason') : ''),
);
const seasonStatusNote = computed(() =>
  model.value.some(hasSeasonStatusConflict) ? t('mv.tv.seasonStatusAuthoritative') : '',
);
/** 体积预算提示：元数据过多（如全量集海报）时保存必然被服务端拒绝，提前告知。 */
const payloadNote = computed(() => {
  if (!isSeasonsPayloadTooLarge(model.value)) return '';
  return t('mv.tv.payloadTooLarge', {
    size: (seasonsPayloadBytes(model.value) / 1024 / 1024).toFixed(1),
    limit: (MEDIA_SEASONS_MAX_BYTES / 1024 / 1024).toFixed(0),
  });
});

function updateNumber(index: number, raw: string): void {
  const number = Math.max(1, Number(raw) || 1);
  if (model.value.some((season, i) => i !== index && season.number === number)) {
    duplicateAttempt.value = t('mv.tv.duplicateSeason');
    resetKey.value += 1;
    return;
  }
  duplicateAttempt.value = '';
  update(index, { number });
}

function update(index: number, patch: Partial<MediaSeason>): void {
  model.value = model.value.map((season, i) => (i === index ? { ...season, ...patch } : season));
}

function remove(index: number): void {
  model.value = model.value.filter((_, i) => i !== index);
  pruneUiState();
}

/** 季集合变化后收敛按季号记的 UI 状态（丢已删季的状态，防串号/无限增长）。 */
function pruneUiState(): void {
  expandedSeasons.value = prunedSeasonState(expandedSeasons.value, model.value);
  episodePage.value = prunedSeasonState(episodePage.value, model.value);
}

function addSeason(): void {
  model.value = [...model.value, { number: nextSeasonNumber(model.value), episodeCount: 0 }].sort(
    (a, b) => (a.number === 0 ? 1 : b.number === 0 ? -1 : a.number - b.number),
  );
  pruneUiState();
}

function setEpisodeCount(index: number, count: number): void {
  const season = model.value[index];
  if (!season) return;
  const episodeCount = Math.max(0, count);
  if (!season.episodes) {
    update(index, { episodeCount });
    return;
  }
  const episodes = season.episodes.slice(0, episodeCount);
  for (let number = episodes.length + 1; number <= episodeCount; number += 1) {
    episodes.push({ number });
  }
  update(index, { episodeCount, episodes });
}

const EPISODE_PAGE_SIZE = 20;
/**
 * 分集编辑展开状态 / 页码：**按季号**记忆（不是数组索引）。
 * 增删季会改变索引（addSeason 还会 sort 把特别篇沉底），按索引记会串到别的季。
 */
const expandedSeasons = ref<SeasonKeyedState<boolean>>({});
const episodePage = ref<SeasonKeyedState<number>>({});
interface EpisodePageView {
  episodes: ReturnType<typeof episodesOf>;
  page: number;
  pages: number;
  total: number;
}
const episodeView = computed<EpisodePageView[]>(() =>
  model.value.map((season) => {
    const all = episodesOf(season);
    const pages = Math.max(1, Math.ceil(all.length / EPISODE_PAGE_SIZE));
    const page = Math.min(Math.max(1, readSeasonState(episodePage.value, season) ?? 1), pages);
    return {
      episodes: all.slice((page - 1) * EPISODE_PAGE_SIZE, page * EPISODE_PAGE_SIZE),
      page,
      pages,
      total: all.length,
    };
  }),
);
function setEpisodePage(index: number, page: number): void {
  const season = model.value[index];
  if (!season) return;
  episodePage.value = writeSeasonState(episodePage.value, season, Math.max(1, page));
}

/** 当前页批量状态：只改本页集，保留其他页已有状态/标题/海报。 */
function setPageEpisodesStatus(index: number, watched: boolean): void {
  const page = episodeView.value[index];
  const season = model.value[index];
  if (!page || !season || page.episodes.length === 0) return;
  const targets = new Set(page.episodes.map((episode) => episode.number));
  const status = watched ? 2 : 0;
  const episodes = episodesOf(season).map((episode) =>
    targets.has(episode.number) ? { ...episode, status } : { ...episode },
  );
  update(index, { episodes, episodeCount: Math.max(season.episodeCount, episodes.length) });
}
async function toggleEpisodes(index: number, event?: MouseEvent): Promise<void> {
  const season = model.value[index];
  if (!season) return;
  const wasExpanded = readSeasonState(expandedSeasons.value, season) === true;
  expandedSeasons.value = writeSeasonState(expandedSeasons.value, season, !wasExpanded);
  if (wasExpanded) return;
  // 仅键盘触发的 click（detail=0）才把焦点送入输入；鼠标/触摸不抢焦点。
  if (event !== undefined && event.detail !== 0) return;
  await nextTick();
  // 季号是稳定键：焦点目标用季号定位（索引会因增删/排序漂移）。
  document.getElementById(`mv-episode-title-${seasonKey(season)}`)?.focus();
}
function isEpisodesExpanded(season: { number?: number }): boolean {
  return readSeasonState(expandedSeasons.value, season) === true;
}

function updateEpisode(
  seasonIndex: number,
  episodeNumber: number,
  patch: { title?: string; posterUrl?: string; status?: number },
): void {
  const season = model.value[seasonIndex];
  if (!season) return;
  const episodes = episodesOf(season).map((episode) =>
    episode.number === episodeNumber ? { ...episode, ...patch } : { ...episode },
  );
  update(seasonIndex, {
    episodes,
    episodeCount: Math.max(season.episodeCount, episodes.length),
  });
}

function addSpecial(): void {
  model.value = [...model.value, { number: 0, title: t('mv.tv.specialsLabel'), episodeCount: 0 }];
  pruneUiState();
}
</script>

<template>
  <section class="mv-section">
    <h3>{{ t('mv.tv.title') }}</h3>
    <div class="mv-season-editor">
      <div
        v-for="(season, index) in model"
        :key="`${season.number}-${index}`"
        class="mv-season-item"
      >
        <div class="mv-season-row">
          <UiInput
            v-if="season.number > 0"
            :key="`season-number-${index}-${resetKey}`"
            class="mv-season-number"
            type="number"
            :model-value="String(season.number)"
            :aria-label="t('mv.tv.seasonNumber')"
            @update:model-value="updateNumber(index, $event)"
          />
          <span v-else class="mv-season-special-label">{{ t('mv.tv.specialsLabel') }}</span>
          <UiInput
            :model-value="season.title ?? ''"
            :placeholder="t('mv.tv.seasonTitle')"
            :aria-label="t('mv.tv.seasonTitle')"
            @update:model-value="
              update(index, { title: $event.trim() === '' ? undefined : $event })
            "
          />
          <UiInput
            class="mv-season-episodes"
            type="number"
            :model-value="String(season.episodeCount)"
            :aria-label="t('mv.tv.episodeCount', { n: season.number })"
            @update:model-value="setEpisodeCount(index, Number($event) || 0)"
          />
          <UiSelect
            class="mv-season-status"
            :model-value="String(season.status ?? 0)"
            :options="statusOptions"
            :aria-label="t('mv.tv.seasonStatus')"
            @update:model-value="update(index, { status: Number($event) })"
          />
          <UiButton
            variant="ghost"
            size="sm"
            data-episodes-toggle
            @click="toggleEpisodes(index, $event)"
          >
            {{ isEpisodesExpanded(season) ? t('mv.tv.hideEpisodes') : t('mv.tv.editEpisodes') }}
          </UiButton>
          <UiButton variant="ghost" size="sm" @click="remove(index)">
            {{ t('mv.tv.removeSeason') }}
          </UiButton>
        </div>
        <div v-if="isEpisodesExpanded(season)" class="mv-episode-editor" data-episode-editor>
          <div
            v-for="episode in episodeView[index]?.episodes ?? []"
            :key="episode.number"
            class="mv-episode-edit-row"
          >
            <span class="mv-episode-edit-number">{{
              t('mv.tv.episodeLabel', { n: episode.number })
            }}</span>
            <UiInput
              :input-id="`mv-episode-title-${seasonKey(season)}`"
              :model-value="episode.title ?? ''"
              :placeholder="t('mv.tv.episodeTitle')"
              :aria-label="t('mv.tv.episodeTitle')"
              @update:model-value="
                updateEpisode(index, episode.number, {
                  title: $event.trim() === '' ? undefined : $event,
                })
              "
            />
            <UiInput
              :model-value="episode.posterUrl ?? ''"
              :placeholder="t('mv.tv.episodePoster')"
              :aria-label="t('mv.tv.episodePoster')"
              @update:model-value="
                updateEpisode(index, episode.number, {
                  posterUrl: $event.trim() === '' ? undefined : $event,
                })
              "
            />
            <UiSelect
              class="mv-episode-status"
              :model-value="String(episode.status ?? 0)"
              :options="statusOptions"
              :aria-label="t('mv.tv.episodeStatus')"
              @update:model-value="updateEpisode(index, episode.number, { status: Number($event) })"
            />
          </div>
          <p v-if="episodesOf(season).length === 0" class="mv-season-note">
            {{ t('mv.tv.noEpisodes') }}
          </p>
          <div v-if="(episodeView[index]?.pages ?? 1) > 1" class="mv-episode-pagination">
            <UiButton
              variant="ghost"
              size="sm"
              :disabled="(episodeView[index]?.page ?? 1) <= 1"
              @click="setEpisodePage(index, (episodeView[index]?.page ?? 1) - 1)"
            >
              ← {{ t('mv.tv.prevPage') }}
            </UiButton>
            <span class="mv-episode-page-label">
              {{
                t('mv.tv.pageOf', {
                  page: episodeView[index]?.page ?? 1,
                  pages: episodeView[index]?.pages ?? 1,
                })
              }}
            </span>
            <UiButton
              variant="ghost"
              size="sm"
              :disabled="(episodeView[index]?.page ?? 1) >= (episodeView[index]?.pages ?? 1)"
              @click="setEpisodePage(index, (episodeView[index]?.page ?? 1) + 1)"
            >
              {{ t('mv.tv.nextPage') }} →
            </UiButton>
            <UiButton
              variant="secondary"
              size="sm"
              data-episode-page-watched
              @click="setPageEpisodesStatus(index, true)"
            >
              {{ t('mv.tv.markPageWatched') }}
            </UiButton>
            <UiButton
              variant="ghost"
              size="sm"
              data-episode-page-unwatched
              @click="setPageEpisodesStatus(index, false)"
            >
              {{ t('mv.tv.markPageUnwatched') }}
            </UiButton>
          </div>
        </div>
      </div>
    </div>
    <p v-if="seasonError" class="mv-season-error" role="alert">{{ seasonError }}</p>
    <p v-if="seasonStatusNote" class="mv-season-note">{{ seasonStatusNote }}</p>
    <p v-if="payloadNote" class="mv-season-error" role="alert">{{ payloadNote }}</p>
    <div class="mv-season-actions">
      <UiButton variant="secondary" size="sm" @click="addSeason">
        ＋ {{ t('mv.tv.addSeason') }}
      </UiButton>
      <UiButton variant="secondary" size="sm" @click="addSpecial">
        ＋ {{ t('mv.tv.addSpecial') }}
      </UiButton>
    </div>
  </section>
</template>
