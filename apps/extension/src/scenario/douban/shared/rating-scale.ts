/**
 * 豆瓣星级换算 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/rating-scale`（「平台特有归一」属
 * 平台适配器职责）；detail/App.vue 与 tests/unit/douban-rating-scale.spec.ts
 * 既有导入面无需改动。
 */
export {
  rating10ToDoubanStars,
  doubanStarsToRating10,
  shouldWriteRecord,
} from '@umm/platform-adapters/douban/rating-scale';
