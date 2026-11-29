/**
 * 色花堂首页分区提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/sehuatang/home-extract`（「页面数据提取 /
 * DOM 提取」属平台适配器职责）；app-home 编排入口与
 * tests/unit/sehuatang-home-extract.spec.ts 既有导入面无需改动。
 */
export {
  extractIndexCategories,
  extractIndexStats,
} from '@umm/platform-adapters/sehuatang/home-extract';
export type {
  SehuatangSubForum,
  SehuatangCategory,
  SehuatangIndexStats,
} from '@umm/platform-adapters/sehuatang/home-extract';
