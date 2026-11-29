/**
 * 豆瓣 CDN 图片规格 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/image-size`（「平台特有 URL 归一」属
 * 平台适配器职责）；detail/photos 等页面与 2 支 spec 既有导入面无需改动。
 */
export { DOUBAN_IMAGE_SIZE, upgradeDoubanImageSrc } from '@umm/platform-adapters/douban/image-size';
