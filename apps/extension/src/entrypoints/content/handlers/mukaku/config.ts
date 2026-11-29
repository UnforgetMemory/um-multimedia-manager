/**
 * Mukaku 站点常量 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/mukaku/config`（「平台识别 / API 端点」属
 * 平台适配器职责）；api/cache/handler/index/queue 各处导入面与
 * tests/unit/mukaku-cache.spec.ts 无需改动。
 */
export { MUKAKU_CONFIG, NETWORK_CONFIG } from '@umm/platform-adapters/mukaku/config';
