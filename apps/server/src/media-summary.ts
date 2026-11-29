/**
 * 列表响应的「季结构瘦身」。
 *
 * 问题：`GET /api/media` 把完整 `seasons`（含每集标题/海报）一起返回。探针实测
 * 一部 10 季 × 20 集带标题与海报的剧集单条 **21.8 KB**；墙一页 200 条 → 约 **4.3 MB**。
 * 而列表卡片只需要 `watchedEpisodes / totalEpisodes / seasonCount` 这几个**数字**
 * （`PosterCard` 的 tvMeta 与 hero 进度条）——分集明细只在详情里用。
 *
 * 影响：
 * - 传输体积放大数十倍（本地回环还能忍，但解析/GC 成本随之上升）；
 * - 前端每张卡片都持有一份完整 seasons 对象，200 张即数百 MB 级的对象图（极端情况）；
 * - 更隐蔽：`seasons` 有 3 MB 的契约上限，一旦单条接近上限，列表就必然超时/失败。
 *
 * 方案：列表接口按 `include=detail` 开关决定是否返回完整 seasons；**默认瘦身**成
 * 「季数 + 总集数 + 已看集数 + 特别篇集数」，字段名与 `MediaSeason` 兼容的子集，
 * 详情接口（`GET /api/media/{id}`）仍返回完整结构。前端列表卡片的 tvMeta 只读这些数字。
 *
 * 为什么不用「另开一个 summary 接口」：那会让前端在两处维护同一个模型的两种形状；
 * 用同一个 `MediaSnapshot` + 空 episodes 更简单，且详情路径天然是全量。
 */
import type { MediaSeason } from '@umm/contracts/api-media';

/** 瘦身后的季（保留季号/标题/状态/海报，去掉逐集明细）。 */
export interface MediaSeasonSummary extends MediaSeason {
  /** 该季总集数（= episodeCount，冗余给出便于前端直接用）。 */
  totalEpisodes: number;
  /** 该季已看集数。 */
  watchedEpisodes: number;
}

/** 单集是否「已看」（与前端 tv-seasons / 服务端统计同口径：status === 2）。 */
function isWatched(status: number | undefined): boolean {
  return status === 2;
}

/**
 * 把完整 seasons 压成摘要。
 *
 * - `episodes` 一律去掉（这是体积来源）；
 * - `episodeCount` 保留（契约要求，且可能大于 `episodes.length`）；
 * - 额外给 `watchedEpisodes`，避免前端为了算进度而要回完整明细。
 *
 * 已看集数必须与前端 `tv-seasons.ts` 的 `watchedEpisodeCount` **同口径**，
 * 否则列表卡片的进度与详情页会互相矛盾：
 * 1. 季 `status === 2`（看过） → 全部集视为已看（逐集明细可能滞后，以显式季状态为权威）；
 * 2. 季 `status === 0`（未看） → 0；
 * 3. 其它（1 想看 / 3 在看 / 未设置） → 数逐集明细里 `status === 2` 的条数。
 *
 * 无明细且无显式状态时，"总集数"取 `episodeCount`（前端 `episodesOf` 会据此生成占位集）。
 */
export function summarizeSeasons(seasons: readonly MediaSeason[]): MediaSeasonSummary[] {
  return seasons.map((season) => {
    const detailed = season.episodes ?? [];
    const totalEpisodes = Math.max(
      season.episodeCount,
      ...detailed.map((episode) => episode.number),
      0,
    );
    const watchedEpisodes =
      season.status === 2
        ? totalEpisodes
        : season.status === 0
          ? 0
          : detailed.filter((episode) => isWatched(episode.status)).length;
    return {
      number: season.number,
      ...(season.title === undefined ? {} : { title: season.title }),
      episodeCount: season.episodeCount,
      ...(season.posterUrl === undefined ? {} : { posterUrl: season.posterUrl }),
      ...(season.status === undefined ? {} : { status: season.status }),
      totalEpisodes,
      watchedEpisodes,
    };
  });
}
