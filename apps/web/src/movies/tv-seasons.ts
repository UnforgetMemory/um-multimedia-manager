/** 剧集季/集/特别篇派生：特别篇 = season.number 0；正片季 = 1..N。 */
import type { MediaEpisode, MediaSeason } from '@umm/contracts/api-media';
import { MEDIA_SEASONS_MAX_BYTES } from '@umm/contracts/media-seasons-limits';

export interface SeasonTotals {
  /** 正片季数量（number > 0）。 */
  seasonCount: number;
  /** 正片总集数。 */
  episodeCount: number;
  /** 特别篇总集数（number === 0）。 */
  specialEpisodeCount: number;
}

export interface SeriesProgress {
  /** 正片已看完季数 / 正片季数。 */
  watchedSeasons: number;
  seasonCount: number;
  /** 特别篇已看集数 / 特别篇总集数。 */
  watchedSpecialEpisodes: number;
  specialEpisodeCount: number;
}

export function regularSeasons(seasons: readonly MediaSeason[]): MediaSeason[] {
  return seasons
    .filter((season) => season.number > 0)
    .slice()
    .sort((a, b) => a.number - b.number);
}

export function specialSeasons(seasons: readonly MediaSeason[]): MediaSeason[] {
  return seasons.filter((season) => season.number === 0);
}

export function seasonTotals(seasons: readonly MediaSeason[]): SeasonTotals {
  let seasonCount = 0;
  let episodeCount = 0;
  let specialEpisodeCount = 0;
  for (const season of seasons) {
    const count = episodesOf(season).length;
    if (season.number === 0) {
      specialEpisodeCount += count;
      continue;
    }
    seasonCount += 1;
    episodeCount += count;
  }
  return { seasonCount, episodeCount, specialEpisodeCount };
}

/**
 * 分集列表：优先使用明细；只有集数时生成占位卡（number 1..N，无封面/状态），
 * 保证「有集数就能进集海报墙」，而不是空白。
 */
export function episodesOf(season: MediaSeason): MediaEpisode[] {
  const detailed = (season.episodes ?? []).slice().sort((a, b) => a.number - b.number);
  const total = Math.max(season.episodeCount, ...detailed.map((episode) => episode.number));
  const byNumber = new Map(detailed.map((episode) => [episode.number, episode]));
  return Array.from({ length: Math.max(0, total) }, (_, index) => {
    const episodeNumber = index + 1;
    return byNumber.get(episodeNumber) ?? { number: episodeNumber };
  });
}

/**
 * 季完成度以显式 season.status 为权威：
 * - status=2 看过 → 全部集视为已看（逐集明细仅作明细，可能滞后）；
 * - status=0 未看 → 0；
 * - status=1/3（想看/在看）→ 统计实际逐集看过数（不回退为整季）。
 * 未设置 status 时才由逐集状态派生。
 */
export function watchedEpisodeCount(season: MediaSeason): number {
  const episodes = episodesOf(season);
  if (season.status === 2) return episodes.length;
  if (season.status === 0) return 0;
  return episodes.filter((episode) => episode.status === 2).length;
}

/** 整季「已看完」：显式 status 优先；无显式状态时所有分集看过才算完成。 */
export function isSeasonWatched(season: MediaSeason): boolean {
  if (season.status !== undefined) return season.status === 2;
  const episodes = episodesOf(season);
  return episodes.length > 0 && episodes.every((episode) => episode.status === 2);
}

/** 显式季状态与逐集「看过/未看」明细冲突（供编辑器提示）。 */
export function hasSeasonStatusConflict(season: MediaSeason): boolean {
  if (season.status !== 2 && season.status !== 0) return false;
  const expected = season.status;
  return episodesOf(season).some(
    (episode) => episode.status !== undefined && episode.status !== expected,
  );
}

/** 系列级完成度：正片看完了多少季；特别篇按集统计。 */
export function seriesProgress(seasons: readonly MediaSeason[]): SeriesProgress {
  const regular = regularSeasons(seasons);
  const specials = specialSeasons(seasons);
  const watchedSpecials = specials.reduce((sum, season) => sum + watchedEpisodeCount(season), 0);
  const specialEpisodeCount = specials.reduce((sum, season) => sum + episodesOf(season).length, 0);
  return {
    watchedSeasons: regular.filter(isSeasonWatched).length,
    seasonCount: regular.length,
    watchedSpecialEpisodes: watchedSpecials,
    specialEpisodeCount,
  };
}

/** 下一个正片季号（无正片季 → 1）。 */
export function nextSeasonNumber(seasons: readonly MediaSeason[]): number {
  const regular = regularSeasons(seasons);
  return (regular[regular.length - 1]?.number ?? 0) + 1;
}

/**
 * 切换某一集的「看过」状态（2 ↔ 0），返回新的 seasons 数组（不修改入参）。
 * 只有集数没有逐集明细时，先用 episodesOf 生成明细再标记，保证标记可持久化。
 */
export function toggleEpisodeWatched(
  seasons: readonly MediaSeason[],
  seasonIndex: number,
  episodeNumber: number,
): MediaSeason[] {
  return seasons.map((season, index) => {
    if (index !== seasonIndex)
      return {
        ...season,
        ...(season.episodes
          ? { episodes: season.episodes.map((episode) => ({ ...episode })) }
          : {}),
      };
    const episodes = episodesOf(season).map((episode) =>
      episode.number === episodeNumber
        ? { ...episode, status: episode.status === 2 ? 0 : 2 }
        : { ...episode },
    );
    return { ...season, episodes, episodeCount: Math.max(season.episodeCount, episodes.length) };
  });
}

/**
 * 整季切换「全部看过/全部未看」：写 season.status，并同步所有分集状态。
 * 已是「整季完成」→ 全部置 0；否则全部置 2（含占位分集）。
 */
export function toggleSeasonWatched(
  seasons: readonly MediaSeason[],
  seasonIndex: number,
): MediaSeason[] {
  return seasons.map((season, index) => {
    const clonedEpisodes = episodesOf(season).map((episode) => ({ ...episode }));
    if (index !== seasonIndex)
      return { ...season, ...(season.episodes ? { episodes: clonedEpisodes } : {}) };
    const nextStatus = isSeasonWatched(season) ? 0 : 2;
    return {
      ...season,
      status: nextStatus,
      episodeCount: Math.max(season.episodeCount, clonedEpisodes.length),
      episodes: clonedEpisodes.map((episode) => ({ ...episode, status: nextStatus })),
    };
  });
}

/** 显式设置某一集状态（2=看过，0=未看）；用于可重放的写请求。 */
export function setEpisodeWatched(
  seasons: readonly MediaSeason[],
  seasonIndex: number,
  episodeNumber: number,
  watched: boolean,
): MediaSeason[] {
  const status = watched ? 2 : 0;
  return seasons.map((season, index) => {
    const episodes = episodesOf(season).map((episode) =>
      index === seasonIndex && episode.number === episodeNumber
        ? { ...episode, status }
        : { ...episode },
    );
    return index === seasonIndex
      ? { ...season, episodes, episodeCount: Math.max(season.episodeCount, episodes.length) }
      : { ...season, ...(season.episodes ? { episodes } : {}) };
  });
}

/** 显式设置整季状态；用于可重放的写请求。 */
export function setSeasonWatched(
  seasons: readonly MediaSeason[],
  seasonIndex: number,
  watched: boolean,
): MediaSeason[] {
  const status = watched ? 2 : 0;
  return seasons.map((season, index) => {
    if (index !== seasonIndex) {
      return {
        ...season,
        ...(season.episodes
          ? { episodes: season.episodes.map((episode) => ({ ...episode })) }
          : {}),
      };
    }
    const episodes = episodesOf(season).map((episode) => ({ ...episode, status }));
    return {
      ...season,
      status,
      episodeCount: Math.max(season.episodeCount, episodes.length),
      episodes,
    };
  });
}

/** 返回重复的季号（含特别篇 0）；用于编辑器内联预校验。 */
export function duplicateSeasonNumbers(seasons: readonly MediaSeason[]): number[] {
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  for (const season of seasons) {
    if (seen.has(season.number)) duplicates.add(season.number);
    seen.add(season.number);
  }
  return [...duplicates];
}

/**
 * 提交前体积预估：seasons 序列化后的 UTF-8 字节数。
 * 与服务端契约（MEDIA_SEASONS_MAX_BYTES）同口径，让编辑大剧集时**先在本地**知道
 * 会不会被拒，而不是等 400/413 才知道。
 */
export function seasonsPayloadBytes(seasons: readonly MediaSeason[]): number {
  const json = JSON.stringify(seasons);
  // 纯 ASCII 时 code unit 数 = 字节数；否则按 UTF-8 上界保守判断后再精算。
  if (json.length * 3 <= MEDIA_SEASONS_MAX_BYTES) {
    // 仍可能是多字节：只有接近预算才需要精算，这里直接给精确值以保持可断言性。
    return new TextEncoder().encode(json).byteLength;
  }
  return new TextEncoder().encode(json).byteLength;
}

/** seasons 是否超出服务端可写预算（用于编辑器内联提示）。 */
export function isSeasonsPayloadTooLarge(seasons: readonly MediaSeason[]): boolean {
  return seasonsPayloadBytes(seasons) > MEDIA_SEASONS_MAX_BYTES;
}
