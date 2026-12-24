import { test, expect } from '@playwright/test';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { fallbackGenreOptions, fallbackYearOptions } from '@umm/web/movies/facet-fallbacks';

/**
 * facets 降级（ADR-132）：dev mock/端点失败时从已加载 entries 生成年份/题材选项。
 */

function entry(year: number | null, genres: string[]): MediaEntryResponse {
  return {
    media: { year, genres },
  } as unknown as MediaEntryResponse;
}

test.describe('facets 降级选项', () => {
  test('年份去重/倒序；空值忽略', () => {
    expect(
      fallbackYearOptions([entry(2014, []), entry(2023, []), entry(2014, []), entry(null, [])]),
    ).toEqual([
      { value: '2023', label: '2023' },
      { value: '2014', label: '2014' },
    ]);
  });

  test('题材 Top14 + 已选保留 + 空串忽略', () => {
    const entries = [
      entry(2020, ['科幻', '冒险', '']),
      entry(2021, ['科幻']),
      entry(2022, ['剧情']),
    ];
    expect(fallbackGenreOptions(entries, new Set())).toEqual([
      { value: '科幻', count: 2 },
      { value: '剧情', count: 1 },
      { value: '冒险', count: 1 },
    ]);
    const selected = fallbackGenreOptions(entries, new Set(['已选长尾']));
    expect(selected.at(-1)).toEqual({ value: '已选长尾', count: 0 });
  });
});
