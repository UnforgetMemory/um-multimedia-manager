/**
 * 状态文案键选择 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/common/status-label-key`（跨平台共享纯件；
 * 适配器层 bangumi-list-extract 需共用）；utils/dom.ts 与
 * tests/unit/status-label-key.spec.ts 既有导入面无需改动。
 */
export { statusLabelKey } from '@umm/platform-adapters/common/status-label-key';
