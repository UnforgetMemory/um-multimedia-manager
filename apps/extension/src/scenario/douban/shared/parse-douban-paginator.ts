/**
 * 豆瓣 paginator 解析 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/douban/parse-douban-paginator`（「DOM 提取 /
 * 平台特有归一」属平台适配器职责）；pages/*-data.ts 各处既有导入面与
 * tests/unit/parse-douban-paginator*.spec.ts 均无需改动。
 */
export {
  parseDoubanPaginator,
  parseDoubanPaginatorDetail,
} from '@umm/platform-adapters/douban/parse-douban-paginator';
export type {
  DoubanPaginatorResult,
  DoubanPaginatorDetail,
} from '@umm/platform-adapters/douban/parse-douban-paginator';
