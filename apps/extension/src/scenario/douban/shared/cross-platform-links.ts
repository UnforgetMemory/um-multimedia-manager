/**
 * 豆瓣跨平台链接提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/cross-platform-links`（「DOM 提取 /
 * 平台特有归一」属平台适配器职责；`UrlIdentity` 同步下沉
 * `@umm/contracts/url-identity`）；use-cross-platform-sync / legacy-bridge 与
 * tests/unit/cross-platform-links.spec.ts 既有导入面无需改动。
 */
export {
  extractCrossPlatformLinks,
  buildCrossPlatformTargets,
} from '@umm/platform-adapters/douban/cross-platform-links';
export type { CrossPlatformTarget } from '@umm/platform-adapters/douban/cross-platform-links';
