import { test, expect } from '@playwright/test';
import { effectScope, nextTick, ref } from 'vue';
import type { MediaFacetsResponse } from '@umm/contracts/api-media';
import { useMediaFacets } from '@umm/web/movies/use-media-facets';
import type { MediaKind } from '@umm/web/movies/use-media-filters';

/**
 * 年份 facets 客户端（ADR-127）：按 kind 取数、过期响应丢弃、失败保持空选项。
 * HTTP 由最小 stub 承担；真实端点由 server-api-media-facets.spec 覆盖。
 */

async function flush(): Promise<void> {
  await nextTick();
  await nextTick();
}

test.describe('媒体 facets composable', () => {
  test('按 kind 取 facets；yearOptions 字符串年份', async () => {
    const calls: Array<MediaKind | undefined> = [];
    const facets: MediaFacetsResponse = {
      genres: [{ genre: '科幻', count: 1 }],
      years: [
        { year: 2023, count: 1 },
        { year: 2014, count: 1 },
      ],
      platforms: [{ platform: 'tmdb', count: 1 }],
    };
    const kind = ref<MediaKind>('movie');
    const scope = effectScope();
    let state: ReturnType<typeof useMediaFacets> | undefined;
    scope.run(() => {
      state = useMediaFacets({
        load: async (value) => {
          calls.push(value);
          return facets;
        },
        kind: () => kind.value,
      });
    });
    await flush();
    expect(calls).toEqual(['movie']);
    expect(state?.yearOptions.value).toEqual([
      { value: '2023', label: '2023' },
      { value: '2014', label: '2014' },
    ]);
    expect(state?.platformOptions.value).toEqual([{ value: 'tmdb', label: 'tmdb' }]);
    kind.value = 'tv';
    await flush();
    expect(calls).toEqual(['movie', 'tv']);
    scope.stop();
  });

  test('过期响应丢弃；失败清空选项（不阻塞墙）', async () => {
    const resolvers: Array<(value: MediaFacetsResponse) => void> = [];
    const kind = ref<MediaKind>('movie');
    const scope = effectScope();
    let state: ReturnType<typeof useMediaFacets> | undefined;
    scope.run(() => {
      state = useMediaFacets({
        load: () =>
          new Promise<MediaFacetsResponse>((resolve) => {
            resolvers.push(resolve);
          }),
        kind: () => kind.value,
      });
    });
    await flush();
    kind.value = 'tv';
    await flush();
    kind.value = 'music';
    await flush();
    // 旧请求（tv）后到，不能覆盖最新 music
    resolvers[2]?.({ genres: [], years: [{ year: 2020, count: 1 }], platforms: [] });
    await flush();
    resolvers[1]?.({ genres: [], years: [{ year: 1999, count: 1 }], platforms: [] });
    await flush();
    expect(state?.yearOptions.value).toEqual([{ value: '2020', label: '2020' }]);

    const failedScope = effectScope();
    let failed: ReturnType<typeof useMediaFacets> | undefined;
    failedScope.run(() => {
      failed = useMediaFacets({
        load: async () => {
          throw new Error('offline');
        },
        kind: () => 'movie',
      });
    });
    await flush();
    expect(failed?.yearOptions.value).toEqual([]);
    failedScope.stop();
    scope.stop();
  });
});
