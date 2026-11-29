/**
 * IMDb tt-id 识别 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已下沉 `@umm/domain/identity/imdb-id`（原因见彼处头注：扩展
 * search-normalizer 与 `@umm/platform-adapters` 的 IMDb 适配器两消费面共用）。
 * 本文件仅保留再导出以冻结既有导入路径（search-normalizer 等无需改动）。
 */
export { extractImdbIdFromText } from '@umm/domain/identity/imdb-id';
