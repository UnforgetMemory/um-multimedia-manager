/**
 * 「新建条目后如何落位」的判定（纯函数）。
 *
 * 此前无论排序与筛选一律 `entries = [created, ...entries]; total += 1`：
 * - 排序是 `title`/`rating` 时，新条目出现在首位是**错的**位置；
 * - 有搜索/状态/标注/题材/评分筛选时，它可能根本不匹配，却仍被显示并让计数虚增。
 *
 * 现在的口径：
 * - 排序=最近更新且**无任何筛选** → 可信地插到首位并 +1（省一次往返）；
 * - 其它情况 → 重新取第一页（服务端是权威的排序/筛选/总数）。
 * 另外：新建的条目**总要能打开详情**，所以若取数后它不在列表里，仍会插到首位
 * （用户刚创建，视觉上便于确认；下次筛选变化即按服务端结果归位）。
 */
import type { MediaFilters } from './use-media-filters';

export interface CreatedPlacement {
  /** 可直接插到列表首位（否则应重新取第一页）。 */
  prepend: boolean;
  /** 插入后是否把总数 +1（重新取数时由服务端返回权威 total，不应再加）。 */
  bumpTotal: boolean;
  /** 是否需要重新取数。 */
  reload: boolean;
}

export function createdPlacement(filters: MediaFilters): CreatedPlacement {
  const sortedByUpdated = filters.sort === 'updated';
  const filtered =
    filters.q !== '' ||
    filters.status !== '' ||
    filters.markIds.size > 0 ||
    filters.genres.size > 0 ||
    filters.minRating !== '';
  if (sortedByUpdated && !filtered) {
    return { prepend: true, bumpTotal: true, reload: false };
  }
  // 有排序/筛选：插首位会错位或不该出现 → 交给服务端；插入时也不再加 total。
  return { prepend: false, bumpTotal: false, reload: true };
}
