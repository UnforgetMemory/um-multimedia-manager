/**
 * Bangumi 浏览列表页纯提取函数 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/bangumi/bangumi-list-extract`（「页面数据提取 /
 * 平台识别」属平台适配器职责）；bangumi-list 编排、router 门控与
 * tests/unit/bangumi-list-extract.spec.ts 既有导入面无需改动。
 */
export {
  extractListItemId,
  extractBrowserPathType,
  extractProviderIdFromKey,
  bangumiTypePrefix,
  bangumiListMarkerSpec,
  bangumiListRatingText,
} from '@umm/platform-adapters/bangumi/bangumi-list-extract';
