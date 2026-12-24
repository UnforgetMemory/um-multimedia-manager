import { test, expect } from '@playwright/test';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MoviesApi } from '@umm/web/movies/api';
import { buildRecreateRequest, recreateDeletedMedia } from '@umm/web/movies/delete-undo';

/**
 * 删除撤销（ADR-130）：快照 → create 请求，locked 补丁，marks 恢复。HTTP 注入桩。
 */

function entry(over: Partial<MediaEntryResponse['media']> = {}): MediaEntryResponse {
  return {
    media: {
      id: 'deleted-1',
      kind: 'movie',
      title: '奥本海默',
      originalTitle: 'Oppenheimer',
      year: 2023,
      summary: null,
      posterUrl: 'https://example.test/p.jpg',
      backdropUrl: null,
      genres: ['剧情'],
      runtime: 180,
      seasons: [],
      status: 2,
      rating: 8,
      comment: 'IMAX',
      locked: false,
      lockedAt: null,
      primaryPlatform: 'tmdb',
      sources: null,
      schemaVersion: 4,
      recordVersion: 3,
      updatedAt: '2026-12-12T00:00:00.000Z',
      ...over,
    },
    links: [
      {
        platform: 'tmdb',
        providerId: '872585',
        store: 'douban_movie',
        storeKey: 'movie::872585',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ],
    marks: [
      {
        id: 'mark-1',
        name: '诺兰',
        color: '#123456',
        createdAt: '2026-12-12T00:00:00.000Z',
      },
    ],
  };
}

function fakeApi(over: Partial<MoviesApi> = {}): MoviesApi {
  return {
    createMedia: async () => entry({ id: 'new-1', recordVersion: 1 }),
    updateMedia: async () => entry({ id: 'new-1', recordVersion: 2, locked: true }),
    setMediaMarks: async () => ({ marks: [] }),
    ...over,
  } as unknown as MoviesApi;
}

test.describe('删除撤销', () => {
  test('buildRecreateRequest：空值不下发；links/status/rating/comment/seasons 带上', () => {
    const request = buildRecreateRequest(entry());
    expect(request).toMatchObject({
      kind: 'movie',
      title: '奥本海默',
      originalTitle: 'Oppenheimer',
      year: 2023,
      posterUrl: 'https://example.test/p.jpg',
      genres: ['剧情'],
      runtime: 180,
      status: 2,
      rating: 8,
      comment: 'IMAX',
      links: [
        {
          platform: 'tmdb',
          providerId: '872585',
          store: 'douban_movie',
          storeKey: 'movie::872585',
        },
      ],
    });
    expect(request).not.toHaveProperty('summary');
    expect(request).not.toHaveProperty('backdropUrl');
    expect(request).not.toHaveProperty('seasons');
  });

  test('recreateDeletedMedia：create + marks；locked 时补 update', async () => {
    const calls: string[] = [];
    const api = fakeApi({
      createMedia: async () => {
        calls.push('create');
        return entry({ id: 'new-1', recordVersion: 1 });
      },
      updateMedia: async (id, input) => {
        calls.push(`update:${id}:${String(input.expectedVersion)}:${String(input.locked)}`);
        return entry({ id, recordVersion: 2, locked: true });
      },
      setMediaMarks: async (id, ids) => {
        calls.push(`marks:${id}:${ids.join(',')}`);
        return { marks: [] };
      },
    });
    const restored = await recreateDeletedMedia(api, entry({ locked: true }));
    expect(calls).toEqual(['create', 'update:new-1:1:true', 'marks:new-1:mark-1']);
    expect(restored.media.locked).toBe(true);
    expect(restored.marks).toHaveLength(1);
  });

  test('未锁定：不补 update；无 marks 不打标', async () => {
    const calls: string[] = [];
    const api = fakeApi({
      createMedia: async () => {
        calls.push('create');
        return entry({ id: 'new-2', recordVersion: 1, locked: false });
      },
      updateMedia: async () => {
        calls.push('update');
        return entry();
      },
      setMediaMarks: async () => {
        calls.push('marks');
        return { marks: [] };
      },
    });
    await recreateDeletedMedia(api, { ...entry(), marks: [] });
    expect(calls).toEqual(['create']);
  });
});
