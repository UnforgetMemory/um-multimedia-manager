// ─── DOM extraction helpers（冻结导入路径的薄再导出，Phase 7 迁移，2026-10-09）───
// 实现已迁 `@umm/platform-adapters/mukaku/dom`（「DOM 提取」属平台适配器职责）；
// apply/cache/detail/handler 各处导入面与 3 支 spec 无需改动。

export {
  imageFileName,
  extractMvId,
  extractLinkedIdsFromDOM,
  PROCESSED_ATTR,
  collectVisibleCards,
} from '@umm/platform-adapters/mukaku/dom';
export type { MvIdSource, CollectedCards } from '@umm/platform-adapters/mukaku/dom';
