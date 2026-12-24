import { expect, test } from '@playwright/test';
import { createdPlacement } from '@umm/web/movies/created-entry';
import { submitCreateEntry } from '@umm/web/movies/create-entry';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MoviesApi } from '@umm/web/movies/api';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';
import type { PendingCreateOperation } from '@umm/web/movies/create-operation';

/**
 * 新建条目落位：
 * 此前一律 `entries = [created, ...entries]; total += 1` —— 排序为 title/rating 时位置错，
 * 有筛选时条目可能根本不该出现且计数虚增。现在按「排序/筛选是否生效」分流。
 */
function makeFilters(over: Partial<MediaFilters> = {}): MediaFilters {
  return {
    q: '',
    status: '',
    kind: 'movie',
    sort: 'updated',
    markIds: new Set<string>(),
    genres: new Set<string>(),
    minRating: '',
    platform: '',
    year: '',
    decade: '',
    ...over,
  };
}

const entry = (id: string) =>
  ({ media: { id, kind: 'movie' }, links: [], marks: [] }) as unknown as MediaEntryResponse;

const form = {
  kind: 'movie',
  title: '新片',
  platform: 'tmdb',
  providerId: 'tt-1',
  storeKey: '',
  posterUrl: '',
};

function makeApi(created: MediaEntryResponse): MoviesApi {
  return { createMedia: async () => created } as unknown as MoviesApi;
}

test.describe('新建条目落位', () => {
  test('createdPlacement：仅「updated 排序 + 无筛选」可直接插首位', () => {
    expect(createdPlacement(makeFilters())).toEqual({
      prepend: true,
      bumpTotal: true,
      reload: false,
    });
    // 换排序 → 交服务端
    for (const sort of ['title', 'rating'] as const) {
      expect(createdPlacement(makeFilters({ sort }))).toMatchObject({
        prepend: false,
        reload: true,
      });
    }
    // 任一筛选 → 交服务端
    const filtered: Array<Partial<MediaFilters>> = [
      { q: '星际' },
      { status: '2' },
      { markIds: new Set(['m1']) },
      { genres: new Set(['科幻']) },
      { minRating: '8' },
    ];
    for (const over of filtered) {
      expect(createdPlacement(makeFilters(over)), JSON.stringify(over)).toMatchObject({
        prepend: false,
        reload: true,
        bumpTotal: false,
      });
    }
  });

  test('无筛选 + updated：插首位、total +1、不重取', async () => {
    const created = entry('new-1');
    const existing = entry('old-1');
    let entries = [existing];
    let total = 1;
    let reloads = 0;
    let pending: PendingCreateOperation | null = null;

    await submitCreateEntry(
      {
        api: makeApi(created),
        filters: makeFilters(),
        getEntries: () => entries,
        setEntries: (next) => (entries = next),
        bumpTotal: () => (total += 1),
        reload: async () => {
          reloads += 1;
        },
        getPendingOperation: () => pending,
        setPendingOperation: (next) => (pending = next),
      },
      form,
    );

    expect(entries.map((item) => item.media.id)).toEqual(['new-1', 'old-1']);
    expect(total).toBe(2);
    expect(reloads, '无需重取').toBe(0);
    expect(pending, '成功后清空幂等键').toBeNull();
  });

  test('有筛选：重新取数以服务端为准；被筛掉时仍插首位便于确认创建结果', async () => {
    const created = entry('new-2');
    let entries = [entry('old-2')];
    let reloads = 0;
    let pending: PendingCreateOperation | null = { operationId: 'op-1', signature: '{}' };

    await submitCreateEntry(
      {
        api: makeApi(created),
        filters: makeFilters({ q: '星际' }),
        getEntries: () => entries,
        setEntries: (next) => (entries = next),
        bumpTotal: () => {
          throw new Error('有筛选时不应手动 bump total');
        },
        reload: async () => {
          reloads += 1;
          entries = [entry('old-2')];
        },
        getPendingOperation: () => pending,
        setPendingOperation: (next) => (pending = next),
      },
      form,
    );

    expect(reloads, '有筛选必须重新取数').toBe(1);
    expect(entries[0]?.media.id, '新条目被筛掉仍插首位').toBe('new-2');
  });

  test('有排序但无筛选：重取后若结果含新条目，不重复插入', async () => {
    const created = entry('new-3');
    let entries: MediaEntryResponse[] = [];
    await submitCreateEntry(
      {
        api: makeApi(created),
        filters: makeFilters({ sort: 'title' }),
        getEntries: () => entries,
        setEntries: (next) => (entries = next),
        bumpTotal: () => {},
        reload: async () => {
          entries = [entry('a-title'), created, entry('z-title')];
        },
        getPendingOperation: () => null,
        setPendingOperation: () => {},
      },
      form,
    );
    expect(entries.map((item) => item.media.id)).toEqual(['a-title', 'new-3', 'z-title']);
  });
});
