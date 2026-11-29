/** Web 媒体详情深链接（hash 路由，不引入 router）：`#media=<id>&season=<n>&episode=<m>`。 */

export interface MediaRoute {
  mediaId: string;
  /** 季索引（在 media.seasons 里的索引，不是季号）；可选，供后续季/集深链接。 */
  seasonIndex?: number;
  /** 集号；可选。 */
  episodeNumber?: number;
}

export function parseMediaHash(hash: string): MediaRoute | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw === '') return null;
  const params = new URLSearchParams(raw);
  const mediaId = params.get('media');
  if (mediaId === null || mediaId.trim() === '') return null;
  const route: MediaRoute = { mediaId };
  const season = params.get('season');
  if (season !== null && /^\d+$/.test(season)) route.seasonIndex = Number(season);
  const episode = params.get('episode');
  if (episode !== null && /^\d+$/.test(episode)) route.episodeNumber = Number(episode);
  return route;
}

export function buildMediaHash(route: MediaRoute): string {
  const params = new URLSearchParams();
  params.set('media', route.mediaId);
  if (route.seasonIndex !== undefined) params.set('season', String(route.seasonIndex));
  if (route.episodeNumber !== undefined) params.set('episode', String(route.episodeNumber));
  return `#${params.toString()}`;
}

/** 从完整 URL/localStorage 无关的 hash 地址替换详情路由；null = 清除。 */
export function replaceMediaHash(
  route: MediaRoute | null,
  location: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location,
  history: Pick<History, 'replaceState'> = window.history,
): void {
  const hash = route === null ? '' : buildMediaHash(route);
  if (location.hash === hash) return;
  history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
}
