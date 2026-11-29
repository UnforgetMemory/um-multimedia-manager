import { expect, test } from '@playwright/test';
import { resolveWallEmptyState, unloadedCount } from '@umm/web/movies/media-wall-state';

/**
 * 电影墙空态决策：客户端筛选只作用于已加载行，超过单页时不能谎报「没有匹配」。
 */
const noFilters = { markIds: new Set<string>(), genres: new Set<string>(), minRating: '' };

test.describe('电影墙空态与客户端筛选', () => {
  test('unloadedCount：已加载不少于 total 时为 0', () => {
    expect(unloadedCount(200, 250)).toBe(50);
    expect(unloadedCount(250, 250)).toBe(0);
    expect(unloadedCount(300, 250)).toBe(0);
  });

  test('空态决策：失败优先，其次「还有未加载」而非「没有匹配」', () => {
    const failed = resolveWallEmptyState({
      failed: true,
      loaded: 0,
      total: 0,
      visible: 0,
      filters: noFilters,
      serverFilterActive: false,
    });
    expect(failed.kind).toBe('error');

    // 关键回归：客户端筛选 + 还有未加载页 → filteredPartial（不得谎报无匹配）
    const partial = resolveWallEmptyState({
      failed: false,
      loaded: 200,
      total: 250,
      visible: 0,
      filters: { ...noFilters, markIds: new Set(['m9']) },
      serverFilterActive: false,
    });
    expect(partial.kind).toBe('filteredPartial');
    expect(partial.remaining).toBe(50);
    expect(partial.titleKey).toBe('mv.wall.filterPendingTitle');

    // 服务端筛选 + 还有未加载页：同样提示未加载（搜索是服务端的，但分页仍可能没取完）
    const serverPartial = resolveWallEmptyState({
      failed: false,
      loaded: 200,
      total: 250,
      visible: 0,
      filters: noFilters,
      serverFilterActive: true,
    });
    expect(serverPartial.kind).toBe('filteredPartial');

    // 全部已加载且筛不出 → 真正的「没有匹配」
    const filtered = resolveWallEmptyState({
      failed: false,
      loaded: 250,
      total: 250,
      visible: 0,
      filters: { ...noFilters, genres: new Set(['恐怖']) },
      serverFilterActive: false,
    });
    expect(filtered.kind).toBe('filtered');
    expect(filtered.titleKey).toBe('mv.wall.noMatchTitle');

    // 无筛选、无数据 → 空库
    const empty = resolveWallEmptyState({
      failed: false,
      loaded: 0,
      total: 0,
      visible: 0,
      filters: noFilters,
      serverFilterActive: false,
    });
    expect(empty.kind).toBe('empty');
    expect(empty.icon).toBe('film');

    // 有可见行时不用于空态；但仍保证 kind 不为 error
    const someRows = resolveWallEmptyState({
      failed: false,
      loaded: 10,
      total: 10,
      visible: 3,
      filters: noFilters,
      serverFilterActive: false,
    });
    expect(someRows.kind).toBe('empty');
  });
});
