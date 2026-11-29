import { test, expect } from '@playwright/test';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { mergeMediaEntries } from '@umm/web/movies/load-more';

/**
 * 「加载更多」合并策略（`apps/web/src/movies/load-more.ts`）。
 *
 * 用最小快照构造条目：这里只关心 id / 标题与"服务端版本优先"的语义。
 */
function entry(id: string, title: string, recordVersion = 1): MediaEntryResponse {
  return {
    media: {
      id,
      kind: 'movie',
      title,
      originalTitle: null,
      year: null,
      summary: null,
      posterUrl: null,
      backdropUrl: null,
      genres: [],
      runtime: null,
      seasons: [],
      status: 0,
      rating: 0,
      comment: null,
      locked: false,
      lockedAt: null,
      primaryPlatform: null,
      sources: {},
      schemaVersion: 4,
      recordVersion,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    links: [],
    marks: [],
  };
}

const ids = (entries: readonly MediaEntryResponse[]): string[] =>
  entries.map((item) => item.media.id);

test.describe('加载更多合并', () => {
  test('无重叠时按服务端顺序追加', () => {
    const merged = mergeMediaEntries(
      [entry('a', 'A'), entry('b', 'B')],
      [entry('c', 'C'), entry('d', 'D')],
    );
    expect(ids(merged)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('offset 窗口重叠：不产生重复行', () => {
    const merged = mergeMediaEntries(
      [entry('a', 'A'), entry('b', 'B')],
      [entry('b', 'B'), entry('c', 'C')],
    );
    expect(ids(merged)).toEqual(['a', 'b', 'c']);
  });

  test('重复项以服务端新版本原地刷新（编辑后）。', () => {
    const merged = mergeMediaEntries(
      [entry('a', '旧标题', 1), entry('b', 'B', 1)],
      [entry('a', '新标题', 2), entry('c', 'C', 1)],
    );
    expect(ids(merged)).toEqual(['a', 'b', 'c']);
    expect(merged[0]?.media.title).toBe('新标题');
    expect(merged[0]?.media.recordVersion).toBe(2);
  });

  test('空集合边界：两侧都空 / 只有一侧', () => {
    expect(mergeMediaEntries([], [])).toEqual([]);
    expect(ids(mergeMediaEntries([], [entry('a', 'A')]))).toEqual(['a']);
    expect(ids(mergeMediaEntries([entry('a', 'A')], []))).toEqual(['a']);
  });
});
