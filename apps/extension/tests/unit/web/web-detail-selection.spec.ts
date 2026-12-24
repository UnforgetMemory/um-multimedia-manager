import { expect, test } from '@playwright/test';
import { effectScope, nextTick, ref } from 'vue';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';
import { useDetailSelection } from '@umm/web/movies/use-detail-selection';

/**
 * 选中态与筛选的协调：
 * 编辑后被筛出的条目要从墙上移出（§100 修复），但**抽屉不能因此消失**——
 * 用户正在详情里操作，卡片被移出后 selected 变 null 会把面板卸载。
 */
function filters(over: Partial<MediaFilters> = {}): MediaFilters {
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

function entry(id: string, marks: string[] = []): MediaEntryResponse {
  return {
    media: { id, kind: 'movie', title: id, status: 0, genres: [], rating: 0 },
    marks: marks.map((markId) => ({ id: markId, name: markId, createdAt: 'x' })),
    links: [],
  } as unknown as MediaEntryResponse;
}

test('编辑被筛出：从墙上移除 + total -1，但详情仍可查看（detached）', async () => {
  const entries = ref<MediaEntryResponse[]>([entry('a'), entry('b', ['mark-a'])]);
  const selectedId = ref<string | null>('b');
  const total = ref(2);
  const activeFilters = filters({ markIds: new Set(['mark-a']) });
  let refreshed = 0;
  let closed = 0;

  const scope = effectScope();
  const api = scope.run(() =>
    useDetailSelection({
      entries,
      selectedId,
      total,
      filters: activeFilters,
      closeEntry: () => (closed += 1),
      refreshStats: () => (refreshed += 1),
      fetchDetail: async () => entry('b'),
    }),
  )!;
  await nextTick();

  expect(api.selected.value?.media.id, '未编辑时选中 b').toBe('b');

  // b 取消标注 → 不再满足筛选
  api.applyUpdated(entry('b', []));
  await nextTick();

  expect(
    entries.value.map((item) => item.media.id),
    'b 已从墙上移除',
  ).toEqual(['a']);
  expect(total.value, 'total 修正为 1').toBe(1);
  expect(api.selected.value?.media.id, '抽屉不能消失（detached 兜住）').toBe('b');
  expect(refreshed, '统计刷新').toBe(1);

  // 关闭详情：清 detached，selected 变 null
  api.closeDetail();
  await nextTick();
  expect(closed, '交给父级关闭').toBe(1);
  expect(api.selected.value).toBeNull();
  scope.stop();
});

test('编辑仍匹配：原地替换，不 detached、不改 total', async () => {
  const entries = ref<MediaEntryResponse[]>([entry('a', ['mark-a'])]);
  const selectedId = ref<string | null>('a');
  const total = ref(1);
  const scope = effectScope();
  const api = scope.run(() =>
    useDetailSelection({
      entries,
      selectedId,
      total,
      filters: filters({ markIds: new Set(['mark-a']) }),
      closeEntry: () => {},
      refreshStats: () => {},
      fetchDetail: async (id) => entry(id),
    }),
  )!;
  await nextTick();

  api.applyUpdated(entry('a', ['mark-a']));
  await nextTick();
  expect(entries.value).toHaveLength(1);
  expect(total.value).toBe(1);
  expect(api.selected.value?.media.id).toBe('a');
  scope.stop();
});

test('无筛选时编辑：永远原地替换（没有条件可比）', async () => {
  const entries = ref<MediaEntryResponse[]>([entry('a')]);
  const selectedId = ref<string | null>('a');
  const total = ref(1);
  const scope = effectScope();
  const api = scope.run(() =>
    useDetailSelection({
      entries,
      selectedId,
      total,
      filters: filters(),
      closeEntry: () => {},
      refreshStats: () => {},
      fetchDetail: async (id) => entry(id),
    }),
  )!;
  await nextTick();
  api.applyUpdated(entry('a', ['mark-x']));
  await nextTick();
  expect(entries.value).toHaveLength(1);
  expect(total.value).toBe(1);
  expect(api.selected.value?.media.id).toBe('a');
  scope.stop();
});
