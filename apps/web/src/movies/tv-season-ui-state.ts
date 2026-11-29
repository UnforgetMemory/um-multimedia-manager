/**
 * 季编辑器的「按季暂存 UI 状态」键与重映射。
 *
 * 缺陷背景：分页页码与展开状态此前以 **seasons 数组索引**为键。删除一季后其后所有季
 * 索引前移，新增季还会 sort（特别篇沉底）——于是「第 3 季展开到第 2 页」的状态会
 * 套到别的季上（甚至串到特别篇），用户的编辑上下文静默错位。
 *
 * 现在改为**按季号**（number）记忆：季号是业务稳定标识（契约要求唯一），
 * 增删季只需在重排后按新顺序查找，不会错位。
 */

/** 按季号索引的 UI 状态表（key = season.number 的字符串形式）。 */
export type SeasonKeyedState<T> = Record<string, T>;

/** 季号 → 状态表的键（number 归一为字符串；缺失季号视为 0）。 */
export function seasonKey(season: { number?: number }): string {
  return String(season.number ?? 0);
}

/**
 * 重排/增删季之后，把状态表按新季号集合收敛：
 * - 保留仍存在的季的状态；
 * - 丢弃已删除季的状态（避免无限增长与串号）；
 * - 新季不带状态（用默认值）。
 */
export function prunedSeasonState<T>(
  state: SeasonKeyedState<T>,
  seasons: readonly { number?: number }[],
): SeasonKeyedState<T> {
  const keys = new Set(seasons.map((season) => seasonKey(season)));
  const next: SeasonKeyedState<T> = {};
  for (const [key, value] of Object.entries(state)) {
    if (keys.has(key)) next[key] = value;
  }
  return next;
}

/** 读取某季状态（无则返回 undefined）。 */
export function readSeasonState<T>(
  state: SeasonKeyedState<T>,
  season: { number?: number },
): T | undefined {
  return state[seasonKey(season)];
}

/** 写入某季状态（返回新对象，便于触发响应式）。 */
export function writeSeasonState<T>(
  state: SeasonKeyedState<T>,
  season: { number?: number },
  value: T,
): SeasonKeyedState<T> {
  return { ...state, [seasonKey(season)]: value };
}
