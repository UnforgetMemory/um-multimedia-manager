/**
 * Bangumi 详情页纯提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/bangumi/bangumi-extract`（逐字搬移，模块保持纯函数与
 * DOM 无关）；本文件仅保留再导出，bangumi.ts 与 router.ts 等既有导入面无需改动。
 */
export {
  extractBangumiSubjectId,
  inferBangumiMediaType,
  extractBangumiStatus,
  extractBangumiRating,
  inferBangumiInterestFromText,
  type BangumiInfoboxRow,
  type BangumiMediaType,
  type BangumiPageStatus,
} from '@umm/platform-adapters/bangumi/bangumi-extract';
