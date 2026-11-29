/**
 * 列表更新后的「是否仍在墙上」判定（从 MoviesView 抽出，尺寸门禁 ≤600 行）。
 */
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MediaFilters } from './use-media-filters';
import { hasServerSideFilters, matchesMediaFilters } from './media-filter-match';

export interface UpdatedEntryResult {
  /** 更新后的列表（可能已剔除不再匹配的条目）。 */
  entries: MediaEntryResponse[];
  /** total 需要修正的增量（-1 / 0）。 */
  totalDelta: number;
}

/**
 * 编辑后把条目写回列表：
 * - 有服务端侧筛选且**不再匹配** → 移出墙上并 -1（此前会继续留在墙上，且计数虚高）；
 * - 否则原地替换。
 */
export function applyEntryUpdate(
  entries: readonly MediaEntryResponse[],
  entry: MediaEntryResponse,
  filters: MediaFilters,
): UpdatedEntryResult {
  const index = entries.findIndex((item) => item.media.id === entry.media.id);
  if (index < 0) return { entries: entries.slice(), totalDelta: 0 };
  if (hasServerSideFilters(filters) && !matchesMediaFilters(entry, filters)) {
    return {
      entries: entries.filter((item) => item.media.id !== entry.media.id),
      totalDelta: -1,
    };
  }
  const next = entries.slice();
  next[index] = entry;
  return { entries: next, totalDelta: 0 };
}
