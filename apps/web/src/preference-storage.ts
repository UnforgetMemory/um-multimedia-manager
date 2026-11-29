/**
 * 容错的偏好存储（主题 / 语言 / 视图共用）。
 *
 * 为什么必须有：`localStorage` 不是「总是可用」的——
 * - Safari 无痕模式、浏览器「阻止所有 Cookie」、部分企业策略下，**连 `getItem` 都会抛
 *   `SecurityError`**；
 * - `setItem` 在配额用尽时抛 `QuotaExceededError`。
 *
 * 而 `main.ts` 在 `mount()` **之前**就调用 `loadStoredTheme()`。一旦抛错，整个 Vue 应用
 * 不会挂载 —— 用户看到的是**白屏**，且没有任何提示。这类故障只在特定浏览器设置下出现，
 * 本地开发永远看不到。
 *
 * 因此：所有偏好读写都走这里。读失败 → 返回 `null`（调用方走默认值）；写失败 → 静默
 * 忽略（偏好没保存是小事，应用崩掉是大事）。
 */

/** 只依赖 getItem/setItem 的最小存储面（便于注入假存储做单测）。 */
export interface PreferenceStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** 取全局 localStorage；不可用（SSR / 被禁 / 抛错）时返回 null。 */
export function defaultStorage(): PreferenceStorage | null {
  try {
    const candidate = (globalThis as { localStorage?: PreferenceStorage }).localStorage;
    if (candidate === undefined || candidate === null) return null;
    // 探测可用性：某些环境下属性存在但一访问就抛。
    const probe = '__umm_probe__';
    candidate.setItem(probe, '1');
    candidate.setItem(probe, '');
    return candidate;
  } catch {
    return null;
  }
}

/** 安全读；存储不可用或抛错 → null。 */
export function readPreference(
  key: string,
  storage: PreferenceStorage | null = defaultStorage(),
): string | null {
  if (storage === null) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * 安全写；存储不可用或抛错 → 返回 false（调用方无需处理，偏好丢失可接受）。
 */
export function writePreference(
  key: string,
  value: string,
  storage: PreferenceStorage | null = defaultStorage(),
): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
