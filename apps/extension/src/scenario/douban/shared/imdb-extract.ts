/**
 * 豆瓣搜索结果条目的 IMDb id 提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/imdb/search-item`（条目级提取）+
 * `@umm/domain/identity/imdb-id`（纯文本识别）；本文件仅保留再导出，
 * search-data 等既有导入面无需改动。
 */
export {
  extractImdbIdFromText,
  extractImdbIdFromItem,
  type SearchItemLike,
} from '@umm/platform-adapters/imdb/search-item';
