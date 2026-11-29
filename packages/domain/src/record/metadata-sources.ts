/**
 * 元数据来源（provenance）—— 轻量方案（data-model.md §3.3，plan §7.2）。
 *
 * 只登记「各字段最后由谁写入」，**不存字段级历史**（计划书 §7.2 明示不做
 * 复杂历史引擎）。生效值规则「manual 永不被采集覆盖」的解析链路已落地
 * （P1，2026-10-10：写边界 `provenance-apply.ts` 的 `applyProvenance`，
 * 接入 background 的 DB_PUT〔origin 门控〕与 DB_SYNC_PAGE_RECORD；手工标记
 * 由 Options 编辑路径内联声明——见 provenance-wave-brief.md）；本模块保持
 * 形状与谓词零依赖。
 */

/** 字段写入来源：平台标识（`Platform.KNOWN` 成员）或 `'manual'`。 */
export interface MetadataSource {
  /** 平台 id 或 'manual'（用户手工编辑）。 */
  source: string;
  /** 写入时间（ISO-8601）。 */
  at: string;
  /** 用户手工覆盖标记：true 时采集侧不得覆盖该字段。 */
  manual?: boolean;
}

/** 字段名 → 来源登记；稀疏表（未登记的字段视为「无来源登记」）。 */
export type MetadataSources = Readonly<Record<string, MetadataSource>>;

/** 用户手工写入的来源登记（`manual` 恒为 true 的唯一构造器）。 */
export function manualSource(at: string): MetadataSource {
  return { source: 'manual', at, manual: true };
}

/** 该字段是否已被用户手工覆盖（采集侧据此跳过写入）。 */
export function isManuallyOverridden(sources: MetadataSources, field: string): boolean {
  return sources[field]?.manual === true;
}
