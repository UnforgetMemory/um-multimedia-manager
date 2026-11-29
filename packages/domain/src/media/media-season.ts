/** 剧集季/集/特别篇建模（跨层共用；domain 内另有等价类型，避免依赖 contracts）。 */

export interface MediaEpisode {
  number: number;
  title?: string;
  posterUrl?: string;
  status?: number;
}

export interface MediaSeason {
  /** 0 = 特别篇（独立于正片季）；1..N = 正片季。 */
  number: number;
  /** 可选展示名（如「第一季」「OVA」）。 */
  title?: string;
  /** 该季/特别篇的集数；0 = 未知。 */
  episodeCount: number;
  /** 季海报。 */
  posterUrl?: string;
  /** 整季状态 0..3。 */
  status?: number;
  /** 分集明细（可缺席）。 */
  episodes?: MediaEpisode[];
}
