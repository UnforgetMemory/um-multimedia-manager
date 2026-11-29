/** 逐集/整季观看写入：显式目标状态 + 乐观更新 + 失败回滚 + 瞬断一次重放（CAS）。 */
import type { MediaEntryResponse, MediaSeason, MediaSnapshot } from '@umm/contracts/api-media';
import { MediaConflictError, type MoviesApi } from './api';
import { episodesOf, setEpisodeWatched, setSeasonWatched } from './tv-seasons';

export interface EpisodeWatchDeps {
  api: MoviesApi;
  getEntry: () => MediaEntryResponse;
  /** 请求前先落 UI（乐观）；失败时由 onRollback 回滚。 */
  onOptimistic?: (entry: MediaEntryResponse) => void;
  onRollback?: (entry: MediaEntryResponse) => void;
  onUpdated: (entry: MediaEntryResponse) => void;
  onSaved: (before: MediaSnapshot, updated: MediaEntryResponse) => void;
  onConflict: (current: MediaEntryResponse) => void;
  onError: (error: unknown) => void;
}

const RETRY_DELAY_MS = 300;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cloneSeasons(seasons: readonly MediaSeason[]): MediaSeason[] {
  return seasons.map((season) => ({
    ...season,
    ...(season.episodes ? { episodes: season.episodes.map((episode) => ({ ...episode })) } : {}),
  }));
}

function patchSeasons(
  api: MoviesApi,
  entry: MediaEntryResponse,
  seasons: MediaSeason[],
  operationId: string,
): Promise<MediaEntryResponse> {
  return api.updateMedia(entry.media.id, {
    expectedVersion: entry.media.recordVersion,
    operationId,
    seasons: cloneSeasons(seasons),
  });
}

function episodeIsDesired(
  entry: MediaEntryResponse,
  seasonIndex: number,
  episodeNumber: number,
  watched: boolean,
): boolean {
  const season = entry.media.seasons?.[seasonIndex];
  if (!season) return false;
  const episode = episodesOf(season).find((item) => item.number === episodeNumber);
  return (episode?.status ?? 0) === (watched ? 2 : 0);
}

function seasonIsDesired(
  entry: MediaEntryResponse,
  seasonIndex: number,
  watched: boolean,
): boolean {
  const season = entry.media.seasons?.[seasonIndex];
  if (!season) return false;
  const status = watched ? 2 : 0;
  return (
    (season.status ?? 0) === status &&
    episodesOf(season).every((episode) => (episode.status ?? 0) === status)
  );
}

async function executeWatch<TArgs extends unknown[]>(
  deps: EpisodeWatchDeps,
  buildSeasons: (media: MediaSnapshot, args: TArgs) => MediaSeason[],
  isDesired: (entry: MediaEntryResponse, args: TArgs) => boolean,
  args: TArgs,
): Promise<void> {
  const entryBefore = deps.getEntry();
  const before = entryBefore.media;
  if (before.kind !== 'tv') return;
  const optimistic: MediaEntryResponse = {
    ...entryBefore,
    media: { ...before, seasons: buildSeasons(before, args) },
  };
  deps.onOptimistic?.(optimistic);

  const operationId = crypto.randomUUID();
  try {
    const updated = await patchSeasons(
      deps.api,
      entryBefore,
      optimistic.media.seasons ?? [],
      operationId,
    );
    deps.onUpdated(updated);
    deps.onSaved(before, updated);
    return;
  } catch (firstError: unknown) {
    if (firstError instanceof MediaConflictError) {
      deps.onRollback?.(entryBefore);
      deps.onConflict(firstError.current);
      return;
    }
    // 瞬断/5xx：拉最新值后按**期望状态**重放一次；若已经满足则直接成功（响应丢失场景）。
    await sleep(RETRY_DELAY_MS);
    try {
      const latest = await deps.api.fetchMediaDetail(before.id);
      const updated = isDesired(latest, args)
        ? latest
        : await patchSeasons(deps.api, latest, buildSeasons(latest.media, args), operationId);
      deps.onUpdated(updated);
      deps.onSaved(before, updated);
      return;
    } catch (retryError: unknown) {
      deps.onRollback?.(entryBefore);
      if (retryError instanceof MediaConflictError) deps.onConflict(retryError.current);
      else deps.onError(retryError);
    }
  }
}

/** 每个 writer 实例一个并发闸；同一时间只允许一条 PATCH。 */
function guard<TArgs extends unknown[]>(
  fn: (...args: TArgs) => Promise<void>,
): (...args: TArgs) => Promise<void> {
  let pending = false;
  return async (...args: TArgs): Promise<void> => {
    if (pending) return;
    pending = true;
    try {
      await fn(...args);
    } finally {
      pending = false;
    }
  };
}

/** 单集写入：目标 watched=true 标记看过，false 标记未看；重试幂等。 */
export function createEpisodeWatchWriter(
  deps: EpisodeWatchDeps,
): (seasonIndex: number, episodeNumber: number, watched: boolean) => Promise<void> {
  return guard((seasonIndex: number, episodeNumber: number, watched: boolean) =>
    executeWatch(
      deps,
      (media, args: [number, number, boolean]) =>
        setEpisodeWatched(media.seasons ?? [], args[0], args[1], args[2]),
      (entry, args: [number, number, boolean]) =>
        episodeIsDesired(entry, args[0], args[1], args[2]),
      [seasonIndex, episodeNumber, watched],
    ),
  );
}

/** 整季写入：目标 watched=true 全部看过，false 全部未看；重试幂等。 */
export function createSeasonWatchWriter(
  deps: EpisodeWatchDeps,
): (seasonIndex: number, watched: boolean) => Promise<void> {
  return guard((seasonIndex: number, watched: boolean) =>
    executeWatch(
      deps,
      (media, args: [number, boolean]) => setSeasonWatched(media.seasons ?? [], args[0], args[1]),
      (entry, args: [number, boolean]) => seasonIsDesired(entry, args[0], args[1]),
      [seasonIndex, watched],
    ),
  );
}
