/**
 * Adult-av id 模型 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/adult-av/models`（「平台特有归一 / 分类」属
 * 平台适配器职责）；background/adult-av、content/javdb、sehuatang 编排与
 * 8 支 spec 等 16 处既有导入面无需改动。
 */
export {
  JAV_IDS_STORE_NAME,
  USAV_IDS_STORE_NAME,
  SEHUATANG_IDS_STORE_NAME,
  normalizeAvId,
  isTidTrackKey,
  extractBaseId,
  matchesBaseId,
  normalizeWatchedIds,
  isUsAvId,
  classifyAvId,
  storeForAvIdKind,
} from '@umm/platform-adapters/adult-av/models';
export type { AvIdKind } from '@umm/platform-adapters/adult-av/models';
