/**
 * 色花堂搜索页结果提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/sehuatang/search-extract`（「页面数据提取 /
 * DOM 提取」属平台适配器职责）；app-search 编排与
 * tests/unit/sehuatang-search-extract.spec.ts 既有导入面无需改动。
 */
export {
  SEARCH_NOISE_FORUM_IDS,
  isSearchNoiseForum,
  parseSearchResultRow,
  extractSearchResults,
  extractSearchMeta,
} from '@umm/platform-adapters/sehuatang/search-extract';
export type {
  SehuatangSearchResult,
  SehuatangSearchMeta,
} from '@umm/platform-adapters/sehuatang/search-extract';
