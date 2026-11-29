/**
 * 界面主题偏好（auto / light / dark）——纯函数 + 存储，应用侧只做接线。
 *
 * 与语言偏好的差异：语言垃圾值是「无偏好」（可再检测），主题**总有值**——
 * 垃圾值一律回落 'auto'。解析结果写 `documentElement.dataset.theme`（'light'|'dark'），
 * CSS 用 `:root[data-theme='dark']` 覆盖变量；auto 由 prefers-color-scheme 解析。
 */
import { readPreference, writePreference, type PreferenceStorage } from './preference-storage';

export type ThemePref = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'umm:web-theme';

export function resolveTheme(pref: ThemePref, prefersDark: boolean): ResolvedTheme {
  if (pref === 'auto') return prefersDark ? 'dark' : 'light';
  return pref;
}

/** 存储不可用时回落 'auto'（挂载前调用，绝不能抛错导致白屏）。 */
export function loadStoredTheme(storage?: PreferenceStorage | null): ThemePref {
  const raw = readPreference(THEME_STORAGE_KEY, storage);
  return raw === 'light' || raw === 'dark' ? raw : 'auto';
}

export function storeTheme(pref: ThemePref, storage?: PreferenceStorage | null): void {
  writePreference(THEME_STORAGE_KEY, pref, storage);
}

/**
 * 应用到根元素。宿主（App.vue / main.ts）负责在预切换与系统配色变化时调用；
 * 默认参数让纯测试也能注入假 root / 系统态。
 */
export function applyTheme(
  pref: ThemePref,
  root: { dataset: Record<string, string | undefined> } = document.documentElement,
  prefersDark: boolean = matchMedia('(prefers-color-scheme: dark)').matches,
): ResolvedTheme {
  const resolved = resolveTheme(pref, prefersDark);
  root.dataset.theme = resolved;
  return resolved;
}
