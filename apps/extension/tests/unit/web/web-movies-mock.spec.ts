import { test, expect } from '@playwright/test';
import { MediaConflictError } from '@umm/web/movies/api';
import { createMockMoviesApi } from '@umm/web/movies/mock';

/**
 * 电影模块 mock 数据层（内存 MoviesApi）：语义与 server 线一致面的钉位。
 * 用途面：dev 缺省数据源（前端快速迭代，不起后端）——CAS 冲突、手工来源登记、
 * marks CRUD/usageCount、整 set 打标必须与 `@umm/contracts` 线形同口径。
 */

test.describe('apps/web 电影模块 mock 数据层', () => {
  test('种子面：12 部电影 + 11 个其他类型条目 + 4 个标注（usageCount 与打标一致）', async () => {
    const api = createMockMoviesApi();
    const list = await api.fetchMedia({ limit: 200 });
    expect(list.total).toBe(23);
    expect(list.entries).toHaveLength(23);
    // 全库 stats：与 server 同语义（忽略筛选）
    const watched = list.entries.filter((entry) => entry.media.status === 2).length;
    const rated = list.entries.filter((entry) => entry.media.rating > 0);
    const average =
      rated.length > 0
        ? Number(
            (rated.reduce((sum, entry) => sum + entry.media.rating, 0) / rated.length).toFixed(2),
          )
        : null;
    expect(list.stats).toEqual({ total: 23, watched, average });
    const none = await api.fetchMedia({ q: 'zzz-none' });
    expect(none.total).toBe(0);
    expect(none.stats, '过滤不缩全库统计').toEqual(list.stats);
    const marks = await api.fetchMarks();
    expect(marks.marks.map((m) => m.name)).toEqual([
      '诺兰导演',
      '高分经典',
      '重看片单',
      '雨天适宜',
    ]);
    const byName = new Map(marks.marks.map((m) => [m.name, m.usageCount]));
    expect(byName.get('诺兰导演')).toBe(4);
    expect(byName.get('高分经典')).toBe(7);
    expect(byName.get('重看片单')).toBe(7);
    expect(byName.get('雨天适宜')).toBe(0);
  });

  test('过滤与排序：q 命中原名、status 精确、rating 降序', async () => {
    const api = createMockMoviesApi();
    const byOriginal = await api.fetchMedia({ q: 'interstellar' });
    expect(byOriginal.total).toBe(1);
    expect(byOriginal.entries[0]?.media.title).toBe('星际穿越');
    const wish = await api.fetchMedia({ status: 1, kind: 'movie' });
    expect(wish.entries.map((e) => e.media.title)).toEqual(['瞬息全宇宙']);

    // 多类型：默认全部类型种子可见；kind 过滤只返回该类型
    const all = await api.fetchMedia({ limit: 200 });
    expect(new Set(all.entries.map((e) => e.media.kind))).toEqual(
      new Set(['movie', 'tv', 'music', 'book', 'game', 'product']),
    );
    const tv = await api.fetchMedia({ kind: 'tv', limit: 200 });
    expect(tv.entries).toHaveLength(2);
    expect(tv.entries.every((e) => e.media.kind === 'tv')).toBe(true);
    const byRating = await api.fetchMedia({ sort: 'rating', limit: 1 });
    expect(byRating.entries[0]?.media.rating).toBe(10);
  });

  test('updateMedia：CAS 成功版本 +1；过期版本抛 MediaConflictError 带服务端现值', async () => {
    const api = createMockMoviesApi();
    const first = (await api.fetchMedia({ limit: 1 })).entries[0]!;
    const updated = await api.updateMedia(first.media.id, {
      expectedVersion: first.media.recordVersion,
      title: '改名测试',
    });
    expect(updated.media.title).toBe('改名测试');
    expect(updated.media.recordVersion).toBe(first.media.recordVersion + 1);

    await expect(
      api.updateMedia(first.media.id, {
        expectedVersion: first.media.recordVersion,
        title: '基于旧版本',
      }),
    ).rejects.toBeInstanceOf(MediaConflictError);
    const conflict = await api
      .updateMedia(first.media.id, { expectedVersion: first.media.recordVersion, title: 'x' })
      .catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(MediaConflictError);
    expect((conflict as MediaConflictError).current.media.title).toBe('改名测试');
    expect((conflict as MediaConflictError).current.media.recordVersion).toBe(
      first.media.recordVersion + 1,
    );
  });

  test('手工来源登记：改动字段落 manual 戳，未动字段保持采集戳', async () => {
    const api = createMockMoviesApi();
    const target = (await api.fetchMedia({ q: '教父' })).entries[0]!;
    expect(target.media.sources?.title?.manual).toBe(false);
    const updated = await api.updateMedia(target.media.id, {
      expectedVersion: target.media.recordVersion,
      comment: '手写短评',
    });
    expect(updated.media.sources?.comment?.manual).toBe(true);
    expect(updated.media.sources?.title?.manual).toBe(false);
  });

  test('createMedia：manual 来源 + links 落位 + 锁定语义（lockedAt 随锁）', async () => {
    const api = createMockMoviesApi();
    const created = await api.createMedia({
      kind: 'movie',
      title: '花样年华',
      year: 2000,
      links: [{ platform: 'tmdb', providerId: '843', storeKey: 'movie::843' }],
    });
    expect(created.media.title).toBe('花样年华');
    expect(created.media.recordVersion).toBe(1);
    expect(created.media.sources?.title?.manual).toBe(true);
    expect(created.links[0]?.storeKey).toBe('movie::843');

    const locked = await api.updateMedia(created.media.id, {
      expectedVersion: 1,
      locked: true,
    });
    expect(locked.media.locked).toBe(true);
    expect(locked.media.lockedAt).not.toBeNull();
  });

  test('setMediaMarks：整 set 幂等替换、未知 mark 拒绝、deleteMark 级联摘除', async () => {
    const api = createMockMoviesApi();
    const target = (await api.fetchMedia({ q: '沙丘' })).entries[0]!;
    const marks = await api.fetchMarks();
    const nolan = marks.marks.find((m) => m.name === '诺兰导演')!;
    const classic = marks.marks.find((m) => m.name === '高分经典')!;

    const tagged = await api.setMediaMarks(target.media.id, [nolan.id, classic.id]);
    expect(tagged.marks.map((m) => m.name)).toEqual(['诺兰导演', '高分经典']);
    const again = await api.setMediaMarks(target.media.id, [nolan.id, classic.id]);
    expect(again.marks).toHaveLength(2);

    await expect(api.setMediaMarks(target.media.id, ['mk-nope'])).rejects.toThrow(/unknown mark/);

    await api.deleteMark(classic.id);
    const after = await api.fetchMediaDetail(target.media.id);
    expect(after.marks.map((m) => m.id)).toEqual([nolan.id]);
    const summary = (await api.fetchMarks()).marks.find((m) => m.id === nolan.id);
    expect(summary?.usageCount).toBe(5);
  });

  test('mock 支持标注/题材/评分筛选（与 server 同语义，dev 下不得静默失效）', async () => {
    const api = createMockMoviesApi();
    const all = await api.fetchMedia({ limit: 200 });

    // 取一条有标注、有题材、有评分的条目作为基准
    const tagged = all.entries.find((entry) => entry.marks.length > 0);
    expect(tagged, '种子必须含打标条目').toBeTruthy();
    const markId = tagged!.marks[0]!.id;
    const byMark = await api.fetchMedia({ markIds: [markId] });
    expect(byMark.total).toBeGreaterThan(0);
    expect(
      byMark.entries.every((entry) => entry.marks.some((mark) => mark.id === markId)),
      '标注筛选：结果都必须带该标注',
    ).toBe(true);
    expect(byMark.total).toBeLessThan(all.total);

    const withGenre = all.entries.find((entry) => (entry.media.genres ?? []).length > 0);
    expect(withGenre, '种子必须含题材').toBeTruthy();
    const genre = withGenre!.media.genres[0]!;
    const byGenre = await api.fetchMedia({ genres: [genre] });
    expect(byGenre.total).toBeGreaterThan(0);
    expect(
      byGenre.entries.every((entry) => (entry.media.genres ?? []).includes(genre)),
      '题材筛选：结果都必须含该题材',
    ).toBe(true);

    const byRating = await api.fetchMedia({ minRating: 8 });
    expect(
      byRating.entries.every((entry) => entry.media.rating >= 8),
      '评分下限',
    ).toBe(true);
    expect(byRating.total).toBeLessThanOrEqual(all.total);

    // 叠加：题材 + 评分（AND）
    const combined = await api.fetchMedia({ genres: [genre], minRating: 9 });
    expect(
      combined.entries.every(
        (entry) => (entry.media.genres ?? []).includes(genre) && entry.media.rating >= 9,
      ),
    ).toBe(true);

    // 空数组 / 0 视为不过滤（与 server 同口径）
    expect((await api.fetchMedia({ markIds: [], genres: [] })).total).toBe(all.total);
    expect((await api.fetchMedia({ minRating: 0 })).total).toBe(all.total);
  });
});
