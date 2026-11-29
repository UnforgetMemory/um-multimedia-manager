/**
 * 色花堂 URL 判型 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/sehuatang/url`（「平台识别 / URL 判型」属
 * 平台适配器职责）；四个编排入口（app / app-home / app-search / app-risk 经
 * 各模块）与 tests/unit/sehuatang-url.spec.ts 既有导入面无需改动。
 */
export {
  extractThreadTidFromUrl,
  isThreadUrl,
  isForumDisplayUrl,
  isIndexUrl,
  isSearchUrl,
  classifyPage,
  isOverlayPage,
  extractSearchKeyword,
  toSafeAbsoluteUrl,
} from '@umm/platform-adapters/sehuatang/url';
export type { SehuatangPageKind } from '@umm/platform-adapters/sehuatang/url';
