/**
 * 视图（tab）偏好持久化：与语言/主题一样记住「上次看的是哪个视图」。
 *
 * 为什么需要：记录镜像用户每次打开都要点一下「记录镜像」，而主题/语言都已持久化 —— 不一致。
 * 只持久化用户可长期停留的三个视图；`gallery` 是开发用画廊，不记忆（避免线上用户被带进 dev 面）。
 */

import { readPreference, writePreference, type PreferenceStorage } from './preference-storage';

export const VIEWS = ['movies', 'records', 'warehouse'] as const;
export type WebView = (typeof VIEWS)[number];

/** localStorage 中的视图偏好键（与语言/主题互不影响）。 */
export const VIEW_STORAGE_KEY = 'umm:web-view';

/** 存储不可用时返回 null（走默认视图），绝不抛错。 */
export function loadStoredView(storage?: PreferenceStorage | null): WebView | null {
  const raw = readPreference(VIEW_STORAGE_KEY, storage);
  return raw !== null && (VIEWS as readonly string[]).includes(raw) ? (raw as WebView) : null;
}

export function storeView(view: WebView, storage?: PreferenceStorage | null): void {
  writePreference(VIEW_STORAGE_KEY, view, storage);
}
