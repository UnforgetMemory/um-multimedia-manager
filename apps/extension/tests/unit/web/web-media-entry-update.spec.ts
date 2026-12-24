import { expect, test } from '@playwright/test';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';
import { hasServerSideFilters, matchesMediaFilters } from '@umm/web/movies/media-filter-match';
import { applyEntryUpdate } from '@umm/web/movies/media-entry-update';

/**
 * 编辑后条目是否仍在墙上。
 *
 * 缺陷复现：按标注「重看」筛选 → 打开某片详情取消该标注 → 卡片仍留在墙上，
 * total 也不变（进详情前已筛好），直到手动刷新才消失。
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

function entry(over: {
  id?: string;
  kind?: string;
  status?: number;
  title?: string | null;
  originalTitle?: string | null;
  genres?: string[];
  rating?: number;
  marks?: string[];
}): MediaEntryResponse {
  return {
    media: {
      id: over.id ?? 'm1',
      kind: over.kind ?? 'movie',
      status: over.status ?? 0,
      title: over.title ?? null,
      originalTitle: over.originalTitle ?? null,
      genres: over.genres ?? [],
      rating: over.rating ?? 0,
    },
    marks: (over.marks ?? []).map((id) => ({ id, name: id, createdAt: 'x' })),
    links: [],
  } as unknown as MediaEntryResponse;
}

test.describe('编辑后条目是否仍满足筛选', () => {
  test('hasServerSideFilters：排序不算筛选；任一筛选项算', () => {
    expect(hasServerSideFilters(makeFilters())).toBe(false);
    expect(hasServerSideFilters(makeFilters({ sort: 'title' })), '排序不算筛选').toBe(false);
    for (const over of [
      { q: 'x' },
      { status: '2' as const },
      { markIds: new Set(['m']) },
      { genres: new Set(['g']) },
      { minRating: '8' as const },
    ]) {
      expect(hasServerSideFilters(makeFilters(over)), JSON.stringify(over)).toBe(true);
    }
  });

  test('标注筛选：取消最后一个匹配标注后不再匹配（关键回归）', () => {
    const filters = makeFilters({ markIds: new Set(['mark-a']) });
    expect(matchesMediaFilters(entry({ marks: ['mark-a'] }), filters)).toBe(true);
    expect(matchesMediaFilters(entry({ marks: ['mark-b'] }), filters)).toBe(false);
    expect(matchesMediaFilters(entry({ marks: [] }), filters)).toBe(false);
  });

  test('状态/题材/评分/类型/标题子串判定与服务端同语义', () => {
    expect(matchesMediaFilters(entry({ status: 2 }), makeFilters({ status: '2' }))).toBe(true);
    expect(matchesMediaFilters(entry({ status: 1 }), makeFilters({ status: '2' }))).toBe(false);
    expect(
      matchesMediaFilters(entry({ genres: ['科幻'] }), makeFilters({ genres: new Set(['科幻']) })),
    ).toBe(true);
    expect(
      matchesMediaFilters(entry({ genres: ['剧情'] }), makeFilters({ genres: new Set(['科幻']) })),
    ).toBe(false);
    expect(matchesMediaFilters(entry({ rating: 9 }), makeFilters({ minRating: '8' }))).toBe(true);
    expect(matchesMediaFilters(entry({ rating: 7 }), makeFilters({ minRating: '8' }))).toBe(false);
    expect(matchesMediaFilters(entry({ kind: 'tv' }), makeFilters({ kind: 'movie' }))).toBe(false);
    // 标题子串大小写不敏感，且匹配 originalTitle
    expect(matchesMediaFilters(entry({ title: 'Interstellar' }), makeFilters({ q: 'inter' }))).toBe(
      true,
    );
    expect(
      matchesMediaFilters(entry({ originalTitle: 'Interstellar' }), makeFilters({ q: 'INTER' })),
    ).toBe(true);
    expect(matchesMediaFilters(entry({ title: '教父' }), makeFilters({ q: 'inter' }))).toBe(false);
  });

  test('applyEntryUpdate：不匹配则移出并 -1；匹配则原地替换；无筛选则始终原地', () => {
    const rows = [entry({ id: 'a' }), entry({ id: 'b', marks: ['mark-a'] })];
    const filters = makeFilters({ markIds: new Set(['mark-a']) });

    // b 取消标注 → 移出 + totalDelta=-1
    const removed = applyEntryUpdate(rows, entry({ id: 'b', marks: [] }), filters);
    expect(removed.entries.map((item) => item.media.id)).toEqual(['a']);
    expect(removed.totalDelta).toBe(-1);

    // b 仍带标注但改了标题 → 原地替换
    const kept = applyEntryUpdate(
      rows,
      entry({ id: 'b', title: '新标题', marks: ['mark-a'] }),
      filters,
    );
    expect(kept.entries.map((item) => item.media.id)).toEqual(['a', 'b']);
    expect(kept.entries[1]?.media.title).toBe('新标题');
    expect(kept.totalDelta).toBe(0);

    // 无筛选：即使改得「不匹配任何条件」也原地替换（没有条件可比）
    const noFilter = applyEntryUpdate(rows, entry({ id: 'b', kind: 'tv' }), makeFilters());
    expect(noFilter.entries).toHaveLength(2);
    expect(noFilter.totalDelta).toBe(0);

    // 条目不在列表里：不动
    const missing = applyEntryUpdate(rows, entry({ id: 'ghost' }), filters);
    expect(missing.entries.map((item) => item.media.id)).toEqual(['a', 'b']);
    expect(missing.totalDelta).toBe(0);
    // 不修改入参
    expect(rows).toHaveLength(2);
  });
});
