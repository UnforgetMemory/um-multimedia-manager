/**
 * 电影墙「结果范围」判定：把空态文案与可操作项集中决策，避免模板里堆 if/else。
 *
 * 背景：标注 / 题材 / 评分筛选**已下沉到服务端 SQL**（分页与过滤同层），所以正常
 * 情况下「筛不出结果」就是真的没有。仍需保留「还有 N 条未加载」分支：用户在已
 * 加载页内翻到空态、但库里还有未取的行时，空态应给「加载更多」而不是「放宽筛选」。
 */
import type { MediaEntryResponse, MediaLibraryStats } from '@umm/contracts/api-media';

/** 客户端筛选面（与服务端筛选互补）。 */
export interface ClientFilterFace {
  markIds: ReadonlySet<string>;
  genres: ReadonlySet<string>;
  minRating: string;
}

/** 是否有任何客户端侧筛选生效。 */
export function hasClientFilters(filters: ClientFilterFace): boolean {
  return filters.markIds.size > 0 || filters.genres.size > 0 || filters.minRating !== '';
}

/** 在已加载行内应用客户端筛选（纯函数，便于单测）。 */
export function applyClientFilters(
  entries: readonly MediaEntryResponse[],
  filters: ClientFilterFace,
): MediaEntryResponse[] {
  let list = entries as MediaEntryResponse[];
  if (filters.markIds.size > 0) {
    list = list.filter((entry) => entry.marks.some((mark) => filters.markIds.has(mark.id)));
  }
  if (filters.genres.size > 0) {
    list = list.filter((entry) =>
      (entry.media.genres ?? []).some((genre) => filters.genres.has(genre)),
    );
  }
  if (filters.minRating !== '') {
    const threshold = Number(filters.minRating);
    list = list.filter((entry) => entry.media.rating >= threshold);
  }
  return list;
}

/** 还没加载的行数（0 = 已加载全部）。 */
export function unloadedCount(loaded: number, total: number): number {
  return Math.max(0, total - loaded);
}

/** Hero 摘要（海报墙上方统计）的展示值：数字已格式化，缺数据用破折号。 */
export interface HeroStats {
  total: string;
  watched: string;
  marks: string;
  average: string;
}

/**
 * Hero 摘要格式化：全库统计优先（搜索/筛选不得把摘要变成「0 部影片」）。
 * 统计未就绪（首屏加载中 / 加载失败）时显示占位符——谎报 0 比空着更误导。
 */
export function buildHeroStats(stats: MediaLibraryStats | null, markCount: number): HeroStats {
  if (!stats) return { total: '—', watched: '—', marks: '—', average: '—' };
  return {
    total: String(stats.total),
    watched: String(stats.watched),
    marks: String(markCount),
    average: stats.average === null ? '—' : stats.average.toFixed(1),
  };
}

export type WallEmptyKind = 'error' | 'empty' | 'filtered' | 'filteredPartial';

export interface WallEmptyState {
  kind: WallEmptyKind;
  /** 空态标题 i18n 键。 */
  titleKey: string;
  /** 空态提示 i18n 键。 */
  hintKey: string;
  /** 装饰图标名。 */
  icon: 'warning' | 'film' | 'search-x';
  /** 未加载行数（仅 filteredPartial 有意义）。 */
  remaining: number;
}

/**
 * 空态决策：优先级 = 加载失败 > 还有未加载页（filteredPartial）> 真无匹配 > 空库。
 * `filteredPartial` 保证「当前页没命中但库里还有未取行」时给加载入口而非放宽筛选。
 */
export function resolveWallEmptyState(input: {
  failed: boolean;
  loaded: number;
  total: number;
  visible: number;
  filters: ClientFilterFace;
  serverFilterActive: boolean;
}): WallEmptyState {
  if (input.failed) {
    return {
      kind: 'error',
      titleKey: 'mv.wall.loadErrorTitle',
      hintKey: 'mv.wall.loadErrorHint',
      icon: 'warning',
      remaining: 0,
    };
  }
  const remaining = unloadedCount(input.loaded, input.total);
  if (
    input.visible === 0 &&
    remaining > 0 &&
    (hasClientFilters(input.filters) || input.serverFilterActive)
  ) {
    return {
      kind: 'filteredPartial',
      titleKey: 'mv.wall.filterPendingTitle',
      hintKey: 'mv.wall.filterPendingHint',
      icon: 'search-x',
      remaining,
    };
  }
  if (input.visible === 0 && (hasClientFilters(input.filters) || input.serverFilterActive)) {
    return {
      kind: 'filtered',
      titleKey: 'mv.wall.noMatchTitle',
      hintKey: 'mv.wall.noMatchHint',
      icon: 'search-x',
      remaining: 0,
    };
  }
  return {
    kind: 'empty',
    titleKey: 'mv.wall.emptyTitle',
    hintKey: 'mv.wall.emptyHint',
    icon: 'film',
    remaining: 0,
  };
}
