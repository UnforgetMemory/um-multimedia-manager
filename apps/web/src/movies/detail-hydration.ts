/**
 * 详情「按需补全」：列表只带季摘要（§116），详情需要完整季/集明细。
 *
 * 背景：列表接口为控制体积，`seasons` 去掉了逐集 `episodes`（只留 totalEpisodes /
 * watchedEpisodes）。但**详情抽屉**要用完整明细渲染季海报墙、分集墙与逐集编辑。
 * 若直接把列表条目当详情用，TV 的季/集层级会退化成「只有集数、没有集」。
 *
 * 判断依据：服务端在列表响应里置 `seasonsOmitted: true`（契约字段，见 api-media.ts）。
 * 早期实现靠「季声明了集数却没有 episodes」猜形状，会误判「本来就没有逐集明细」的剧集；
 * 标记化后无歧义，启发式仅作老服务端兜底。
 */
import type { MediaEntryResponse } from '@umm/contracts/api-media';

/**
 * 该条目是否需要拉全量详情。
 *
 * 判据优先用服务端的**显式标记** `seasonsOmitted`（列表接口置 true）——
 * 早先版本靠「tv 且有季声明集数却没 episodes」猜形状，会对「只有 episodeCount、
 * 本来就没有逐集明细」的剧集多发一次必然相同的请求。标记化后不再有歧义。
 *
 * 保留形状启发式作为兜底：老服务端/第三方实现可能不返回该标记。
 */
export function needsDetailHydration(entry: MediaEntryResponse): boolean {
  if (entry.media.kind !== 'tv') return false;
  // 显式标记是权威：true=摘要（要拉）、false=已经是全量（不要拉）
  if (entry.media.seasonsOmitted === true) return true;
  if (entry.media.seasonsOmitted === false) return false;
  // 老服务端/第三方实现不返回该标记时，退回形状启发式
  const seasons = entry.media.seasons ?? [];
  if (seasons.length === 0) return false;
  return seasons.some((season) => season.episodeCount > 0 && season.episodes === undefined);
}

export interface HydrationDeps {
  /** 拉全量详情。 */
  fetchDetail: (id: string) => Promise<MediaEntryResponse>;
  /** 当前选中条目（已为 null 时不动作）。 */
  selected: () => MediaEntryResponse | null;
  /** 补全完成回调（父级写回列表/暂存）。 */
  onHydrated: (entry: MediaEntryResponse) => void;
  /** 失败回调（可选；静默失败也可接受——详情退化为摘要视图）。 */
  onError?: (error: unknown) => void;
}

/**
 * 对一个条目做补全：需要时拉详情并回调；不需要时**不发起请求**。
 * @returns 是否实际发起请求
 */
export async function hydrateEntry(
  deps: HydrationDeps,
  entry: MediaEntryResponse | null,
): Promise<boolean> {
  if (entry === null || !needsDetailHydration(entry)) return false;
  const id = entry.media.id;
  try {
    const full = await deps.fetchDetail(id);
    // 期间用户可能已切走：只在仍选中同一条时才写回
    if (deps.selected()?.media.id !== id) return true;
    deps.onHydrated(full);
    return true;
  } catch (error) {
    deps.onError?.(error);
    return true;
  }
}
