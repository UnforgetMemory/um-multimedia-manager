/**
 * facets 不可用时的降级选项（ADR-132）。
 *
 * 真实 server 的 facets 失败/为空时（dev mock 无该端点），从**已加载 entries** 兜底，
 * 至少让当前页可筛选；服务端正常时始终优先 facets（全库口径）。
 */
import type { MediaEntryResponse } from '@umm/contracts/api-media';

export interface FallbackGenreOption {
  value: string;
  count: number;
}

export function fallbackYearOptions(
  entries: readonly MediaEntryResponse[],
): Array<{ value: string; label: string }> {
  const years = new Set<number>();
  for (const entry of entries) {
    if (entry.media.year !== null) years.add(entry.media.year);
  }
  return [...years]
    .sort((a, b) => b - a)
    .map((year) => ({ value: String(year), label: String(year) }));
}

export function fallbackGenreOptions(
  entries: readonly MediaEntryResponse[],
  selected: ReadonlySet<string>,
  topN = 14,
): FallbackGenreOption[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const genre of entry.media.genres ?? []) {
      if (genre !== '') counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, topN)
    .map(([value, count]) => ({ value, count }));
  for (const genre of selected) {
    if (!top.some((option) => option.value === genre)) {
      top.push({ value: genre, count: counts.get(genre) ?? 0 });
    }
  }
  return top;
}
