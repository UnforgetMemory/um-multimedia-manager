import { expect, test } from '@playwright/test';
import type {
  MediaEntryResponse,
  MediaSnapshot,
  MediaUpdateRequest,
} from '@umm/contracts/api-media';
import { MediaConflictError, type MoviesApi } from '@umm/web/movies/api';
import { createEpisodeWatchWriter, createSeasonWatchWriter } from '@umm/web/movies/episode-watch';

function media(overrides: Partial<MediaSnapshot> = {}): MediaSnapshot {
  return {
    id: 'm1',
    kind: 'tv',
    title: '黑镜',
    originalTitle: null,
    year: 2011,
    summary: null,
    posterUrl: null,
    backdropUrl: null,
    genres: ['科幻'],
    runtime: 60,
    seasons: [
      {
        number: 1,
        episodeCount: 2,
        episodes: [
          { number: 1, status: 2 },
          { number: 2, status: 0 },
        ],
      },
    ],
    status: 2,
    rating: 9,
    comment: null,
    locked: false,
    lockedAt: null,
    primaryPlatform: null,
    sources: null,
    schemaVersion: 4,
    recordVersion: 3,
    updatedAt: '2026-11-14T00:00:00.000Z',
    ...overrides,
  };
}

function entry(current: MediaSnapshot): MediaEntryResponse {
  return { media: current, links: [], marks: [] };
}

test.describe('逐集/整季观看写入', () => {
  test('单集：CAS 版本 + 显式目标状态 + 乐观回调先于成功', async () => {
    const before = media();
    const calls: MediaUpdateRequest[] = [];
    const optimisticEntries: MediaEntryResponse[] = [];
    const updatedEntries: MediaEntryResponse[] = [];
    const api = {
      updateMedia: async (id: string, input: MediaUpdateRequest) => {
        expect(id).toBe('m1');
        calls.push(input);
        return entry(media({ seasons: input.seasons ?? [], recordVersion: 4 }));
      },
    } as unknown as MoviesApi;
    const writer = createEpisodeWatchWriter({
      api,
      getEntry: () => entry(before),
      onOptimistic: (value) => optimisticEntries.push(value),
      onUpdated: (value) => updatedEntries.push(value),
      onSaved: () => {},
      onConflict: () => {
        throw new Error('不应冲突');
      },
      onError: () => {
        throw new Error('不应失败');
      },
    });

    await writer(0, 2, true);
    expect(optimisticEntries[0]?.media.seasons?.[0]?.episodes?.[1]?.status).toBe(2);
    expect(calls[0]?.expectedVersion).toBe(3);
    expect(calls[0]?.seasons?.[0]?.episodes?.[1]?.status).toBe(2);
    expect(updatedEntries).toHaveLength(1);
  });

  test('整季：一次 PATCH 显式写回全部集与 season.status', async () => {
    const before = media();
    const seen: { payload?: MediaUpdateRequest } = {};
    const api = {
      updateMedia: async (_id: string, input: MediaUpdateRequest) => {
        seen.payload = input;
        return entry(media({ seasons: input.seasons ?? [], recordVersion: 4 }));
      },
    } as unknown as MoviesApi;
    const writer = createSeasonWatchWriter({
      api,
      getEntry: () => entry(before),
      onUpdated: () => {},
      onSaved: () => {},
      onConflict: () => {},
      onError: () => {},
    });
    await writer(0, false);
    expect(seen.payload?.seasons?.[0]?.status).toBe(0);
    expect(seen.payload?.seasons?.[0]?.episodes?.map((episode) => episode.status)).toEqual([0, 0]);
  });

  test('并发闸：请求在途时重复写入被忽略', async () => {
    const before = media();
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let updateCalls = 0;
    const api = {
      updateMedia: () => {
        updateCalls += 1;
        return pending.then(() => entry(media({ recordVersion: 4 })));
      },
    } as unknown as MoviesApi;
    const writer = createEpisodeWatchWriter({
      api,
      getEntry: () => entry(before),
      onUpdated: () => {},
      onSaved: () => {},
      onConflict: () => {},
      onError: () => {},
    });
    const first = writer(0, 1, true);
    await writer(0, 2, true);
    expect(updateCalls, '在途只发一次 PATCH').toBe(1);
    release?.();
    await first;
  });

  test('瞬断重试：若服务端已满足期望状态，直接确认且不回滚', async () => {
    const before = media();
    const rolledBack: MediaEntryResponse[] = [];
    const updated: MediaEntryResponse[] = [];
    const alreadyDesired = media({
      recordVersion: 4,
      seasons: [
        {
          number: 1,
          episodeCount: 2,
          episodes: [
            { number: 1, status: 2 },
            { number: 2, status: 2 },
          ],
        },
      ],
    });
    const api = {
      updateMedia: async () => {
        throw new Error('network');
      },
      fetchMediaDetail: async () => entry(alreadyDesired),
    } as unknown as MoviesApi;
    const writer = createEpisodeWatchWriter({
      api,
      getEntry: () => entry(before),
      onRollback: (value) => rolledBack.push(value),
      onUpdated: (value) => updated.push(value),
      onSaved: () => {},
      onConflict: () => {},
      onError: () => {
        throw new Error('重试不应失败');
      },
    });
    await writer(0, 2, true);
    expect(rolledBack).toHaveLength(0);
    expect(updated[0]?.media.seasons?.[0]?.episodes?.[1]?.status).toBe(2);
  });

  test('瞬断重试：按最新版本与期望状态重放一次', async () => {
    const before = media();
    let updateCalls = 0;
    const latest = media({ recordVersion: 7 });
    const payloads: MediaUpdateRequest[] = [];
    const api = {
      updateMedia: async (_id: string, input: MediaUpdateRequest) => {
        updateCalls += 1;
        payloads.push(input);
        if (updateCalls === 1) throw new Error('network');
        return entry(media({ seasons: input.seasons ?? [], recordVersion: 8 }));
      },
      fetchMediaDetail: async () => entry(latest),
    } as unknown as MoviesApi;
    const writer = createEpisodeWatchWriter({
      api,
      getEntry: () => entry(before),
      onUpdated: () => {},
      onSaved: () => {},
      onConflict: () => {},
      onError: () => {
        throw new Error('重试不应失败');
      },
    });
    await writer(0, 2, true);
    expect(updateCalls).toBe(2);
    expect(payloads[1]?.expectedVersion, '重试使用最新版本').toBe(7);
  });

  test('最终失败/冲突：回滚快照并分别走 onError/onConflict', async () => {
    const before = media();
    const errors: unknown[] = [];
    const conflicts: MediaEntryResponse[] = [];
    const rolledBack: MediaEntryResponse[] = [];
    const api = {
      updateMedia: async () => {
        throw new Error('network');
      },
      fetchMediaDetail: async () => {
        throw new Error('still down');
      },
    } as unknown as MoviesApi;
    const writer = createEpisodeWatchWriter({
      api,
      getEntry: () => entry(before),
      onRollback: (value) => rolledBack.push(value),
      onUpdated: () => {},
      onSaved: () => {},
      onConflict: (value) => conflicts.push(value),
      onError: (error) => errors.push(error),
    });
    await writer(0, 1, true);
    expect(errors).toHaveLength(1);
    expect(rolledBack[0]?.media.seasons).toEqual(before.seasons);

    const current = entry(media({ recordVersion: 9 }));
    const conflictApi = {
      updateMedia: async () => {
        throw new MediaConflictError(current);
      },
    } as unknown as MoviesApi;
    const conflictWriter = createEpisodeWatchWriter({
      api: conflictApi,
      getEntry: () => entry(before),
      onRollback: (value) => rolledBack.push(value),
      onUpdated: () => {},
      onSaved: () => {},
      onConflict: (value) => conflicts.push(value),
      onError: (error) => errors.push(error),
    });
    await conflictWriter(0, 1, true);
    expect(conflicts[0]?.media.recordVersion).toBe(9);
  });
});
