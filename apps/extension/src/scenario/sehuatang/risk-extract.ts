/**
 * 色花堂风控页检测与提取 —— 冻结导入路径的薄再导出（Phase 7 迁移，2026-10-09）。
 *
 * 实现已迁 `@umm/platform-adapters/sehuatang/risk-extract`（「DOM 提取」属
 * 平台适配器职责）；主入口风控检测（sehuatang-main 优先于 classifyPage）、
 * app-risk 编排与 tests/unit/sehuatang-risk.spec.ts 既有导入面无需改动。
 */
export { isRiskGateDocument, extractRiskGate } from '@umm/platform-adapters/sehuatang/risk-extract';
export type {
  SehuatangRiskEnter,
  SehuatangRiskGate,
} from '@umm/platform-adapters/sehuatang/risk-extract';
