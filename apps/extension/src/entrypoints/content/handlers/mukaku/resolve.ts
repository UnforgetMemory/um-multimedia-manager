/**
 * Mukaku 卡片判定 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/mukaku/resolve`（「平台特有判定」属平台适配器
 * 职责）；apply/handler 导入面与 tests/unit/mukaku-resolve.spec.ts 无需改动。
 */
export { resolveCardState } from '@umm/platform-adapters/mukaku/resolve';
export type { CardAction, ResolveContext } from '@umm/platform-adapters/mukaku/resolve';
