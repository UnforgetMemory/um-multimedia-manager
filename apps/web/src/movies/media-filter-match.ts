/**
 * 「条目是否仍满足当前筛选」的本地判定。
 *
 * 背景：筛选已下沉到服务端 SQL（§89），列表是服务端过滤后的结果。但**编辑**发生在
 * 客户端：在详情里取消最后一个匹配的标注、改状态、改题材/评分后，条目可能已经
 * 不再满足当前筛选——否则它**继续留在墙上**且计数虚高。
 *
 * 判定本身委托给 `media-filter-criteria` 的唯一原语（与 dev mock 共用一份实现），
 * 本文件只负责把 UI 的 `MediaFilters` 翻译成原语入参。
 */
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { matchesCriteria, type FilterCriteria } from './media-filter-criteria';
import type { MediaFilters } from './use-media-filters';

/** 当前是否有任何服务端侧筛选生效（排序不算筛选）。 */
export function hasServerSideFilters(filters: MediaFilters): boolean {
  return (
    filters.q.trim() !== '' ||
    filters.status !== '' ||
    filters.markIds.size > 0 ||
    filters.genres.size > 0 ||
    filters.minRating !== ''
  );
}

/** UI 筛选面 → 原语判定入参。 */
export function toFilterCriteria(filters: MediaFilters): FilterCriteria {
  return {
    kind: filters.kind,
    ...(filters.status !== '' ? { status: Number(filters.status) } : {}),
    ...(filters.q.trim() !== '' ? { q: filters.q } : {}),
    ...(filters.markIds.size > 0 ? { markIds: [...filters.markIds] } : {}),
    ...(filters.genres.size > 0 ? { genres: [...filters.genres] } : {}),
    ...(filters.minRating !== '' ? { minRating: Number(filters.minRating) } : {}),
  };
}

/** 条目是否仍满足筛选（与服务端 SQL 同语义；实现见 media-filter-criteria）。 */
export function matchesMediaFilters(entry: MediaEntryResponse, filters: MediaFilters): boolean {
  return matchesCriteria(
    {
      kind: entry.media.kind,
      title: entry.media.title,
      originalTitle: entry.media.originalTitle,
      status: entry.media.status,
      rating: entry.media.rating,
      genres: entry.media.genres ?? [],
      markIds: entry.marks.map((mark) => mark.id),
    },
    toFilterCriteria(filters),
  );
}
