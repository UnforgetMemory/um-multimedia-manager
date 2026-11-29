/**
 * 豆瓣共享提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/douban-extract`（「DOM 提取 /
 * 平台特有归一」属平台适配器职责）；pages/*-data.ts 十余处既有导入面
 * 与 tests/unit/douban-extract-families.spec.ts 均无需改动。
 */
export {
  parseRating,
  extractUserProfileInfo,
  extractCollectPageShell,
} from '@umm/platform-adapters/douban/douban-extract';
export type {
  UserProfileInfo,
  CollectPageShell,
} from '@umm/platform-adapters/douban/douban-extract';
