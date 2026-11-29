import { expect, test } from '@playwright/test';
import { useMediaClientFilters } from '@umm/web/movies/use-media-client-filters';
import {
  KIND_OPTIONS,
  useMediaFilters,
  type MediaFilters,
} from '@umm/web/movies/use-media-filters';

/**
 * 媒体库筛选模型（web）：类型/状态 v-model 桥写回 filters 并触发重取；
 * 选项由 KIND_OPTIONS 派生（全部 + movie/tv/music/book/game），不硬编码在视图。
 */
test.describe('媒体库筛选模型', () => {
  test('类型 Tab：6 类型（无「全部」）；写回 filters 并触发 reload', () => {
    const filters: MediaFilters = {
      q: '',
      status: '',
      kind: 'movie',
      sort: 'updated',
      markIds: new Set<string>(),
      genres: new Set<string>(),
      minRating: '',
    };
    let reloads = 0;
    const t = (key: string): string => key;
    const { kindModel, kindOptions, createKindOptions } = useMediaFilters({
      filters,
      reload: () => {
        reloads += 1;
      },
      t,
    });

    expect(kindOptions.value.map((option) => option.value)).toEqual([...KIND_OPTIONS]);
    expect(createKindOptions.value.map((option) => option.value)).toEqual([...KIND_OPTIONS]);

    kindModel.value = 'tv';
    expect(filters.kind).toBe('tv');
    expect(reloads).toBe(1);
    // 同值不重复请求
    kindModel.value = 'tv';
    expect(reloads).toBe(1);
    kindModel.value = 'movie';
    expect(filters.kind).toBe('movie');
    expect(reloads).toBe(2);
  });

  test('状态/排序选项：全部 + 4 状态；排序三档', () => {
    const filters: MediaFilters = {
      q: '',
      status: '',
      kind: 'movie',
      sort: 'updated',
      markIds: new Set<string>(),
      genres: new Set<string>(),
      minRating: '',
    };
    let reloads = 0;
    const { statusModel, statusOptions, sortOptions } = useMediaFilters({
      filters,
      reload: () => {
        reloads += 1;
      },
      t: (key) => key,
    });

    expect(statusOptions.value.map((option) => option.value)).toEqual(['', '0', '1', '2', '3']);
    expect(sortOptions.value.map((option) => option.value)).toEqual(['updated', 'title', 'rating']);
    statusModel.value = '2';
    expect(filters.status).toBe('2');
    expect(reloads).toBe(1);
    statusModel.value = '2';
    expect(reloads).toBe(1);
  });

  test('客户端筛选 composable：题材选项统计/切换/清空与商品评分隐藏', async () => {
    const { reactive, ref } = await import('vue');
    const entries = ref([
      { media: { id: 'a', kind: 'tv', genres: ['科幻', '悬疑'], rating: 9 } },
      { media: { id: 'b', kind: 'tv', genres: ['剧情'], rating: 0 } },
    ] as unknown as never[]);
    const filters: MediaFilters = reactive({
      q: '',
      status: '',
      kind: 'tv',
      sort: 'updated',
      markIds: new Set<string>(),
      genres: new Set<string>(),
      minRating: '',
    });
    const client = useMediaClientFilters({ entries, filters, t: (key) => key });
    expect(client.genreOptions.value.map((option) => option.value)).toEqual([
      '剧情',
      '科幻',
      '悬疑',
    ]);
    expect(client.showRatingFilter.value).toBe(true);
    client.toggleGenre('科幻');
    expect([...filters.genres]).toEqual(['科幻']);
    expect(client.genreFilterLabel.value).toBe('mv.detail.genres');
    client.clearClientFilters();
    expect(filters.genres.size).toBe(0);

    filters.kind = 'product';
    expect(client.showRatingFilter.value, '商品不展示评分门槛').toBe(false);
    expect(client.genreFilterLabel.value, '商品题材标签为分类').toBe('mv.filters.category');
    client.clearClientFilters();
    expect(filters.genres.size).toBe(0);
  });

  test('切类型自动清空题材/评分筛选（不留上一个类型的选中项）', async () => {
    const { reactive, ref, nextTick } = await import('vue');
    const entries = ref([] as unknown as never[]);
    const filters: MediaFilters = reactive({
      q: '',
      status: '',
      kind: 'music',
      sort: 'updated',
      markIds: new Set<string>(),
      genres: new Set(['摇滚']),
      minRating: '8',
    });
    useMediaClientFilters({ entries, filters, t: (key) => key });
    // 切到图书：上一种类的题材（摇滚）在新类型里不存在，必须清掉，
    // 否则会出现「筛选生效但没有对应 chip 可取消」的死角。
    filters.kind = 'book';
    await nextTick();
    expect(filters.genres.size, '题材筛选被清空').toBe(0);
    expect(filters.minRating, '评分门槛被清空').toBe('');

    // 同类型内反复赋值不应误清（watch 只在值变化时触发）
    filters.genres = new Set(['小说']);
    filters.kind = 'book';
    await nextTick();
    expect(filters.genres.size, '同类型不误清').toBe(1);
  });
});
