/**
 * 豆瓣搜索结果条目的 IMDb id 提取（Phase 7 首迁适配器，2026-10-09）。
 *
 * 从 `scenario/douban/shared/imdb-extract.ts` 迁入条目级提取；纯文本识别
 * （三种形态）已再下沉 `@umm/domain/identity/imdb-id`（扩展的
 * search-normalizer 与本地适配器共用）。行为逐字保留。
 */
import { extractImdbIdFromText } from '@umm/domain/identity/imdb-id';

export { extractImdbIdFromText };

/** Minimal SearchItem shape (decoupled from the page type for testability). */
export interface SearchItemLike {
  id?: number | string;
  title?: string;
  abstract?: string;
  abstract_2?: string;
  url?: string;
  imdb?: string;
}

/**
 * Extract an IMDb id from a search item.
 *
 * Priority: top-level `imdb` field → abstract / abstract_2 / url text.
 * The top-level key is a defensive probe for Douban __DATA__ variants;
 * the text scan covers the DOM-fallback path (.meta → abstract/abstract_2).
 */
export function extractImdbIdFromItem(item: SearchItemLike): string | null {
  if (typeof item.imdb === 'string' && item.imdb.trim()) {
    const direct = extractImdbIdFromText(item.imdb);
    if (direct) return direct;
  }
  const text = [item.abstract, item.abstract_2, item.url]
    .filter((s): s is string => typeof s === 'string' && s.length > 0)
    .join(' ');
  return extractImdbIdFromText(text);
}
