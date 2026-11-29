/**
 * 标题-年份拆分 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/title-year`（「页面数据提取」属
 * 平台适配器职责）；search 卡片与 tests/unit/title-year.spec.ts 既有导入面
 * 无需改动。
 */
export { splitTitleYear } from '@umm/platform-adapters/douban/title-year';
export type { TitleYearSplit } from '@umm/platform-adapters/douban/title-year';
