/**
 * 色花堂帖子标题 → AV 番号提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/sehuatang/sehuatang-extract`（「页面数据提取 /
 * 平台特有归一」属平台适配器职责）；sehuatang-main 静默记录、列表/搜索/详情
 * 编排与 3 支 spec 既有导入面无需改动。
 */
export {
  extractUsAvIdFromTitle,
  extractAvIdFromTitle,
  collectThreadTrackKeys,
  resolveThreadWatchKey,
  shouldDimOnNavigate,
  parseThreadRow,
  collectNewThreadRows,
  partitionInitialVisible,
  parseThreadList,
} from '@umm/platform-adapters/sehuatang/sehuatang-extract';
export { extractThreadIdFromUrl } from '@umm/platform-adapters/sehuatang/sehuatang-extract';
export type {
  SehuatangThread,
  ThreadTrackSource,
} from '@umm/platform-adapters/sehuatang/sehuatang-extract';
