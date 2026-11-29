/**
 * 评分钳制（整数 0–10）——评分语义的域侧唯一实现（Phase 7 迁移，2026-10-09）。
 *
 * 原为 app 的 `libraries/utils` 中 `Utils.clampRating10`；随 IMDb 适配器下沉
 * platform-adapters 而需要被包侧消费，故上移 domain（app 侧 Utils 保留同名
 * 委托，行为逐字不变）。
 * 2026-10-11 设计裁定：评分为整数 0–10（原 0.5 步长退役）——四舍五入到整数档，
 * 站点侧半星输入在换算后同样落入整数（如 4.5 星 ×2 = 9）。
 */
export function clampRating10(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(10, Math.round(num)));
}
