/**
 * 豆瓣 subject id 提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/douban-subject-id-extract`
 * （「外部标识提取」属平台适配器职责）；homepage / music-homepage / trailer
 * 三处既有导入面无需改动。
 */
export {
  extractSubjectId,
  extractSubjectIdFromUrl,
} from '@umm/platform-adapters/douban/douban-subject-id-extract';
