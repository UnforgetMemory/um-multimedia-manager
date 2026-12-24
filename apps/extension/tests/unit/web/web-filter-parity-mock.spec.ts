import { test, expect } from '@playwright/test';
import { createMockMoviesApi } from '@umm/web/movies/mock';
import { matchesMediaFilters } from '@umm/web/movies/media-filter-match';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';
import type { ListMediaQuery } from '@umm/contracts/api-media';

/**
 * 筛选语义的**第三条腿**守卫：dev mock ↔ 客户端谓词。
 *
 * 背景：筛选语义现在有三份实现——服务端 SQL、客户端谓词 `matchesMediaFilters`、
 * dev 内存 mock 的 `fetchMedia`。§101 已钉住 SQL↔谓词；mock 此前只靠一条单测抽查。
 * 这里把 mock 也接进同一套一致性断言：
 *   mock(筛选) 的结果 === 全量条目经 matchesMediaFilters 过滤的结果
 * 因为谓词已与 SQL 一致，这条也间接保证 mock 与生产一致。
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

/** MediaFilters → mock 的查询参数（与 MoviesView / 服务端同口径）。 */
function toQuery(f: MediaFilters): Partial<ListMediaQuery> {
  return {
    kind: f.kind,
    sort: f.sort,
    limit: 500,
    offset: 0,
    ...(f.status !== '' ? { status: Number(f.status) } : {}),
    ...(f.q !== '' ? { q: f.q } : {}),
    ...(f.markIds.size > 0 ? { markIds: [...f.markIds] } : {}),
    ...(f.genres.size > 0 ? { genres: [...f.genres] } : {}),
    ...(f.minRating !== '' ? { minRating: Number(f.minRating) } : {}),
  };
}

const CASES: Array<{ name: string; make: (marks: string[], genres: string[]) => MediaFilters }> = [
  { name: '无筛选', make: () => filters() },
  { name: '状态', make: () => filters({ status: '2' }) },
  { name: '标题子串', make: () => filters({ q: '星际' }) },
  { name: '标题子串（无匹配）', make: () => filters({ q: '不存在的片名' }) },
  { name: '标注（单个）', make: (marks) => filters({ markIds: new Set([marks[0]!]) }) },
  { name: '标注（两个）', make: (marks) => filters({ markIds: new Set(marks.slice(0, 2)) }) },
  { name: '题材（单个）', make: (_marks, genres) => filters({ genres: new Set([genres[0]!]) }) },
  {
    name: '题材（两个）',
    make: (_marks, genres) => filters({ genres: new Set(genres.slice(0, 2)) }),
  },
  { name: '评分下限 8', make: () => filters({ minRating: '8' }) },
  { name: '评分下限 9', make: () => filters({ minRating: '9' }) },
  {
    name: '组合：题材 + 评分',
    make: (_marks, genres) => filters({ genres: new Set([genres[0]!]), minRating: '8' }),
  },
  {
    name: '组合：标注 + 题材',
    make: (marks, genres) =>
      filters({ markIds: new Set([marks[0]!]), genres: new Set([genres[0]!]) }),
  },
  { name: '类型 tv', make: () => filters({ kind: 'tv' }) },
];

test.describe('筛选语义漂移守卫：dev mock 与客户端谓词一致', () => {
  for (const testCase of CASES) {
    test(`一致性：${testCase.name}`, async () => {
      const api = createMockMoviesApi();
      const all = await api.fetchMedia({ limit: 500 });
      const marks = [...new Set(all.entries.flatMap((entry) => entry.marks.map((m) => m.id)))];
      const genres = [...new Set(all.entries.flatMap((entry) => entry.media.genres ?? []))].sort();
      // 种子必须足够丰富，否则用例会「空转通过」
      expect(marks.length, '种子含多个标注').toBeGreaterThan(1);
      expect(genres.length, '种子含多个题材').toBeGreaterThan(2);

      const f = testCase.make(marks, genres);
      const viaMock = (await api.fetchMedia(toQuery(f))).entries
        .map((entry) => entry.media.id)
        .sort();
      const viaPredicate = all.entries
        .filter((entry) => matchesMediaFilters(entry, f))
        .map((entry) => entry.media.id)
        .sort();
      expect(viaMock, `mock 与谓词必须一致（${testCase.name}）`).toEqual(viaPredicate);
    });
  }

  test('边界：空数组 / minRating 0 不过滤；title 排序时 mock 仍内部一致', async () => {
    const api = createMockMoviesApi();
    const all = await api.fetchMedia({ limit: 500 });
    expect((await api.fetchMedia({ markIds: [], genres: [] })).total).toBe(all.total);
    expect((await api.fetchMedia({ minRating: 0 })).total).toBe(all.total);

    // 排序不影响「命中集合」，只影响顺序
    for (const sort of ['updated', 'title', 'rating'] as const) {
      const page = await api.fetchMedia({ sort, limit: 500 });
      expect(page.entries.map((e) => e.media.id).sort(), `${sort} 不改变命中集合`).toEqual(
        all.entries.map((e) => e.media.id).sort(),
      );
    }
  });
});
