/**
 * Pure helpers + shared status constants for the video-overlay module (T18).
 *
 * No DOM, no extension APIs — safe to import from unit tests. The six
 * functions below are locked verbatim by tests/unit/video-overlay.spec.ts.
 */

/**
 * Status FILL colors（白墨实底）：0=NONE 1=WISHLIST 2=DONE 3=DOING。
 *
 * ADR-040：并入 ADR-033 iOS 语言（web-ui theme.css 同源档）——wish=紫（ADR-036）、
 * done=ios-st-done、doing=systemBlue 实底、none=中性灰（此处的 NONE 是「未标记」不是
 * 「不想看」，沿用中性语义而非红色）。白字对比：5.46 / 6.04 / 5.39 / 5.57，全部 ≥AA。
 */
export const STATUS_COLORS = ['#69696e', '#8944ab', '#1b7a3d', '#0066cc'] as const;
/**
 * Status TEXT colors on DARK host cards（深色宿主卡上的徽章文字档）。
 * 深卡上直接用 fill 档会掉到 2.4–3.5:1；浅一档的 iOS dark status text 在
 * bilibili #2a2a3e / youtube #212121 上实测 4.88–7.09，全部 ≥AA。
 */
export const STATUS_TEXT_COLORS_DARK = ['#98989d', '#bf8be0', '#4cd07d', '#64b5ff'] as const;
export const STATUS_LABELS = ['未看', '想看', '已看', '在看'] as const;
/** Display order of status buttons in the modal: NONE WISHLIST DOING DONE */
export const STATUS_DISPLAY_ORDER = [0, 1, 3, 2] as const;

/** decision-3: canonical store key for video media ('movie::<id>'). */
export function storeKey(id: string): string {
  return 'movie::' + id;
}

/** Completion % required to auto-mark DONE, by duration in seconds. */
export function calcThreshold(duration: number): number {
  if (duration <= 0) return 55;
  if (duration < 300) return 55; // < 5min
  if (duration < 900) return 60; // 5-15min
  if (duration < 2700) return 65; // 15-45min
  if (duration < 3600) return 70; // 45-60min
  return 70; // > 60min
}

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

/** Extract an 11-char YouTube videoId from a card href (`?v=` param). */
export function parseYoutubeVideoId(href: string): string | null {
  if (!href) return null;
  let search: string;
  try {
    search = new URL(href, 'https://www.youtube.com').search;
  } catch {
    return null;
  }
  const v = new URLSearchParams(search).get('v');
  return v && YOUTUBE_ID_RE.test(v) ? v : null;
}

/** Extract an 11-char YouTube videoId from location.search. */
export function parseYoutubeSearchId(search: string): string | null {
  if (!search) return null;
  const v = new URLSearchParams(search).get('v');
  return v && YOUTUBE_ID_RE.test(v) ? v : null;
}

/** Bilibili bvid from pathname (+ optional search for /list/ pages). */
export function parseBilibiliBvid(pathname: string, search?: string): string | null {
  const pathMatch = pathname.match(/^\/video\/(BV[a-zA-Z0-9]+)\/?$/i);
  const bvId = pathMatch?.[1];
  if (bvId) return bvId;
  if (pathname.startsWith('/list/')) {
    const bvidParam = search ? new URLSearchParams(search).get('bvid') : null;
    if (bvidParam && /^BV[a-zA-Z0-9]+$/.test(bvidParam)) return bvidParam;
  }
  return null;
}

/** Bilibili bvid from a recommendation card href. */
export function parseBilibiliBvidFromHref(href: string): string | null {
  if (!href) return null;
  let pathname: string;
  try {
    pathname = new URL(href, 'https://www.bilibili.com').pathname;
  } catch {
    return null;
  }
  const m = pathname.match(/\/video\/(BV[a-zA-Z0-9]+)/i);
  return m?.[1] ?? null;
}
