import { expect, test } from '@playwright/test';
import {
  asciiLower,
  matchesCriteria,
  type FilterableEntry,
  type FilterCriteria,
} from '@umm/web/movies/media-filter-criteria';

/**
 * 筛选唯一原语（客户端谓词与 dev mock 共用一份实现）。
 *
 * 关键点：大小写折叠必须**只折叠 ASCII A–Z**，与 SQLite `LIKE` 默认行为一致。
 * `String.prototype.toLowerCase()` 会转换非 ASCII（如 'İ'），造成与 SQL 不同的结果。
 */
function entry(over: Partial<FilterableEntry> = {}): FilterableEntry {
  return { kind: 'movie', status: 0, rating: 0, genres: [], markIds: [], ...over };
}

test.describe('筛选原语', () => {
  test('asciiLower 只折叠 ASCII 大写（与 SQLite LIKE 一致）', () => {
    expect(asciiLower('InterStellar')).toBe('interstellar');
    expect(asciiLower('星际穿越 ABC')).toBe('星际穿越 abc');
    // 非 ASCII 不被改动（toLowerCase 会把它变成 'i̇'）
    expect(asciiLower('İstanbul')).toBe('İstanbul');
    expect(asciiLower('İstanbul')).not.toBe('İstanbul'.toLowerCase());
    expect(asciiLower('ÄÖÜ')).toBe('ÄÖÜ');
  });

  test('各维度：kind/status 精确；q 子串；标注与题材 OR；评分下限', () => {
    expect(matchesCriteria(entry({ kind: 'tv' }), { kind: 'movie' })).toBe(false);
    expect(matchesCriteria(entry({ kind: 'movie' }), { kind: 'movie' })).toBe(true);
    expect(matchesCriteria(entry({ kind: 'movie' }), {}), '未给 kind 则不限').toBe(true);

    expect(matchesCriteria(entry({ status: 2 }), { status: 2 })).toBe(true);
    expect(matchesCriteria(entry({ status: 1 }), { status: 2 })).toBe(false);

    expect(matchesCriteria(entry({ title: 'Interstellar' }), { q: 'inter' })).toBe(true);
    expect(matchesCriteria(entry({ originalTitle: 'Interstellar' }), { q: 'INTER' })).toBe(true);
    expect(matchesCriteria(entry({ title: '教父' }), { q: 'inter' })).toBe(false);
    expect(matchesCriteria(entry({ title: '星际穿越' }), { q: '  星际  ' }), 'q 两端空白被裁').toBe(
      true,
    );
    expect(matchesCriteria(entry({ title: 'x' }), { q: '   ' }), '全空白 q 不过滤').toBe(true);

    expect(matchesCriteria(entry({ markIds: ['a'] }), { markIds: ['a', 'b'] })).toBe(true);
    expect(matchesCriteria(entry({ markIds: ['c'] }), { markIds: ['a', 'b'] })).toBe(false);
    expect(matchesCriteria(entry({ markIds: [] }), { markIds: ['a'] })).toBe(false);
    expect(matchesCriteria(entry({ markIds: ['a'] }), { markIds: [] }), '空数组不过滤').toBe(true);

    expect(matchesCriteria(entry({ genres: ['科幻'] }), { genres: ['科幻', '剧情'] })).toBe(true);
    expect(matchesCriteria(entry({ genres: ['喜剧'] }), { genres: ['科幻'] })).toBe(false);

    expect(matchesCriteria(entry({ rating: 8 }), { minRating: 8 })).toBe(true);
    expect(matchesCriteria(entry({ rating: 7 }), { minRating: 8 })).toBe(false);
    expect(matchesCriteria(entry({ rating: 0 }), { minRating: 0 }), '0 不过滤').toBe(true);
    expect(
      matchesCriteria(entry({ rating: undefined }), { minRating: 5 }),
      '缺 rating 视为 0',
    ).toBe(false);
  });

  test('多维 AND 叠加；单维内部 OR', () => {
    const criteria: FilterCriteria = {
      kind: 'movie',
      status: 2,
      q: '星',
      markIds: ['a', 'b'],
      genres: ['科幻', '冒险'],
      minRating: 7,
    };
    const hit = entry({
      kind: 'movie',
      status: 2,
      title: '星际穿越',
      markIds: ['b'],
      genres: ['冒险', '剧情'],
      rating: 9,
    });
    expect(matchesCriteria(hit, criteria)).toBe(true);
    // 逐项破坏，每一项都必须能单独让判定失败（证明 AND 生效）
    const breakers: Array<Partial<FilterableEntry>> = [
      { kind: 'tv' },
      { status: 1 },
      { title: '教父' },
      { markIds: ['c'] },
      { genres: ['喜剧'] },
      { rating: 6 },
    ];
    for (const breaker of breakers) {
      expect(matchesCriteria({ ...hit, ...breaker }, criteria), JSON.stringify(breaker)).toBe(
        false,
      );
    }
  });

  test('LIKE 元字符按字面处理（% _ 不作通配符）', () => {
    expect(matchesCriteria(entry({ title: '100% Real' }), { q: '100%' })).toBe(true);
    expect(matchesCriteria(entry({ title: '100 Real' }), { q: '100%' })).toBe(false);
    expect(matchesCriteria(entry({ title: 'a_b' }), { q: 'a_b' })).toBe(true);
    expect(matchesCriteria(entry({ title: 'axb' }), { q: 'a_b' })).toBe(false);
  });
});
