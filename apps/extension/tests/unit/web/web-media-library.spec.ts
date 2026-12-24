/**
 * 电影墙库装载（`apps/web/src/movies/use-media-library.ts`，ADR-059）。
 *
 * 只测状态机 + 依赖注入（不碰 DOM/网络）：
 * - **追加分页**按 id 合并（offset 分页 + 并发写入会让窗口重叠；重复项取服务端新版本）；
 * - **过期响应**丢弃（搜索连打/切筛选）；
 * - **失败不当空库**：`replace` 失败清空，`append` 失败保留已加载行；
 * - 统计刷新失败**静默**（hero 短暂滞后好过错误横幅）。
 */
import { test, expect } from '@playwright/test';
import { effectScope, nextTick, reactive, ref } from 'vue';
import type {
  MediaEntryResponse,
  MediaLibraryStats,
  MediaListResponse,
} from '@umm/contracts/api-media';
import type { MoviesApi } from '@umm/web/movies/api';
import { LIBRARY_PAGE_SIZE, useMediaLibrary } from '@umm/web/movies/use-media-library';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';

function media(id: string, title = id): MediaEntryResponse {
  return { media: { id, title, kind: 'movie', recordVersion: 1 }, links: [], marks: [] } as never;
}

function stats(total: number): MediaLibraryStats {
  return { total, watched: 0, average: 0 } as MediaLibraryStats;
}

function listResponse(ids: string[], total = ids.length): MediaListResponse {
  return { entries: ids.map((id) => media(id)), total, stats: stats(total) };
}

function filtersOf(overrides: Partial<MediaFilters> = {}): MediaFilters {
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
    ...overrides,
  };
}

interface Harness {
  scope: ReturnType<typeof effectScope>;
  library: ReturnType<typeof useMediaLibrary>;
  error: ReturnType<typeof ref<string>>;
  queries: Record<string, unknown>[];
  calls: string[];
}

function harness(
  fetchMedia: (query: Record<string, unknown>) => Promise<MediaListResponse>,
  options: { filters?: MediaFilters } = {},
): Harness {
  const scope = effectScope();
  const error = ref('');
  const queries: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const api = {
    fetchMedia: (query: Record<string, unknown>) => {
      queries.push(query);
      return fetchMedia(query);
    },
    fetchMarks: () => Promise.resolve({ marks: [{ id: 'm1', name: '诺兰', color: '#000' }] }),
  } as unknown as MoviesApi;
  const library = scope.run(() =>
    useMediaLibrary({
      api,
      filters: reactive(filtersOf(options.filters)),
      error,
      describe: (e) => (e instanceof Error ? e.message : String(e)),
    }),
  ) as ReturnType<typeof useMediaLibrary>;
  return { scope, library, error, queries, calls };
}

test.describe('库装载状态机', () => {
  test('首屏取数：查询串带 kind/sort/limit/offset，写入 entries/total/stats', async () => {
    const h = harness(async () => listResponse(['a', 'b'], 2));
    await h.library.loadEntries();
    expect(h.queries[0]).toMatchObject({
      kind: 'movie',
      sort: 'updated',
      limit: LIBRARY_PAGE_SIZE,
      offset: 0,
    });
    expect(h.library.entries.value.map((e) => e.media.id)).toEqual(['a', 'b']);
    expect(h.library.total.value).toBe(2);
    expect(h.library.libraryStats.value?.total).toBe(2);
    expect(h.library.loading.value).toBe(false);
    h.scope.stop();
  });

  test('筛选条件按需进查询串（空值不带键）', async () => {
    const h = harness(async () => listResponse([]), {
      filters: {
        ...filtersOf(),
        q: 'dune',
        status: '2',
        markIds: new Set(['m1']),
        minRating: '8',
        year: '',
        decade: '',
      },
    });
    await h.library.loadEntries();
    expect(h.queries[0]).toMatchObject({ q: 'dune', status: 2, markIds: ['m1'], minRating: 8 });
    expect(h.queries[0]).not.toHaveProperty('genres');
    h.scope.stop();
  });

  test('追加分页按 id 合并（重叠窗口取服务端新版本）', async () => {
    let call = 0;
    const h = harness(async () => {
      call += 1;
      return call === 1 ? listResponse(['a', 'b'], 3) : listResponse(['b', 'c'], 3);
    });
    await h.library.loadEntries();
    h.library.loadMore();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.library.entries.value.map((e) => e.media.id)).toEqual(['a', 'b', 'c']);
    expect(h.queries[1]?.offset).toBe(2);
    expect(h.library.canLoadMore.value).toBe(false);
    h.scope.stop();
  });

  test('canLoadMore 按 total 判断（本页没满但还有后续）', async () => {
    const h = harness(async () => listResponse(['a'], 500));
    await h.library.loadEntries();
    expect(h.library.canLoadMore.value).toBe(true);
    h.scope.stop();
  });

  test('过期响应被丢弃：慢的旧请求不得覆盖新结果', async () => {
    const first = (() => {
      let resolve!: (value: MediaListResponse) => void;
      const promise = new Promise<MediaListResponse>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    })();
    let call = 0;
    const h = harness(async () => {
      call += 1;
      return call === 1 ? first.promise : listResponse(['new'], 1);
    });
    const slow = h.library.loadEntries();
    const fast = h.library.loadEntries();
    await fast;
    expect(h.library.entries.value.map((e) => e.media.id)).toEqual(['new']);
    first.resolve(listResponse(['stale'], 1));
    await slow;
    expect(
      h.library.entries.value.map((e) => e.media.id),
      '旧响应不得覆盖',
    ).toEqual(['new']);
    expect(h.library.loading.value).toBe(false);
    h.scope.stop();
  });

  test('replace 失败：清空 entries/total/stats 并写错误（不得显示成空库）', async () => {
    const h = harness(async () => {
      throw new Error('boom');
    });
    await h.library.loadEntries();
    expect(h.error.value).toBe('boom');
    expect(h.library.entries.value).toHaveLength(0);
    expect(h.library.total.value).toBe(0);
    expect(h.library.libraryStats.value).toBeNull();
    h.scope.stop();
  });

  test('append 失败：保留已加载行（只写错误）', async () => {
    let call = 0;
    const h = harness(async () => {
      call += 1;
      if (call === 1) return listResponse(['a'], 3);
      throw new Error('append failed');
    });
    await h.library.loadEntries();
    h.library.loadMore();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.error.value).toBe('append failed');
    expect(
      h.library.entries.value.map((e) => e.media.id),
      '追加失败不清空已加载行',
    ).toEqual(['a']);
    h.scope.stop();
  });

  test('统计刷新失败静默：保留上一次值', async () => {
    let call = 0;
    const h = harness(async (query) => {
      call += 1;
      if (call === 1) return listResponse(['a'], 7);
      if (query.limit === 1) throw new Error('stats failed');
      return listResponse(['a'], 7);
    });
    await h.library.loadEntries();
    expect(h.library.libraryStats.value?.total).toBe(7);
    await h.library.refreshStats();
    expect(h.library.libraryStats.value?.total, '统计失败不清空 hero').toBe(7);
    expect(h.error.value, '统计失败不污染错误横幅').toBe('');
    h.scope.stop();
  });

  test('取数成功后才触发加载完毕钩子（服务端筛选标记）', async () => {
    const h = harness(async () => listResponse([], 0));
    const seen: string[] = [];
    h.library.setLoadedHook(() => seen.push('loaded'));
    await h.library.loadEntries();
    expect(seen).toEqual(['loaded']);

    const failing = harness(async () => {
      throw new Error('x');
    });
    const seen2: string[] = [];
    failing.library.setLoadedHook(() => seen2.push('loaded'));
    await failing.library.loadEntries();
    expect(seen2, '失败不应标记筛选已生效').toEqual([]);
    h.scope.stop();
    failing.scope.stop();
  });

  test('retry 清错误并同时重拉标注与影片', async () => {
    const h = harness(async () => listResponse(['a'], 1));
    h.error.value = 'previous';
    h.library.retry();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.error.value).toBe('');
    expect(h.library.marks.value).toHaveLength(1);
    expect(h.library.entries.value).toHaveLength(1);
    h.scope.stop();
  });
});
