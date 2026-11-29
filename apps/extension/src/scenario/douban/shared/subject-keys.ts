/**
 * 豆瓣 subject 键映射 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/subject-keys`（「外部标识提取 / 键映射」
 * 属平台适配器职责；`Domain` 同步下沉 `@umm/domain/record/record-domain`）；
 * doulist-detail/homepage/personage(-creations) 页面、use-record-cache、
 * record-input-parser 与 2 支 spec 既有导入面无需改动。
 */
export {
  subjectTypeFromHref,
  subjectIdFromUrl,
  candidateRecordKeys,
  matchesVisibleId,
  doubanRecordType,
} from '@umm/platform-adapters/douban/subject-keys';
export type { DoubanRecordType } from '@umm/platform-adapters/douban/subject-keys';
