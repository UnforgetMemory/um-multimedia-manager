/**
 * Web 界面文案（自有三语：zh-CN / zh-TW / en）。
 *
 * 归属：web 是独立应用，不与扩展的 vue-i18n 词典共享文件（跨应用隔离，
 * D2 白名单只允许 contracts）——如需共用术语，走 contracts 或各自的复制。
 * 运行时解析在 `../i18n.ts`（ADR-041 轻量 shim：插值/英语复数/响应式 locale），
 * 本文件的扁平点号键仍是唯一词典事实源；en 值须纯 ASCII（有 spec 钉）。
 */
import { readPreference, writePreference, type PreferenceStorage } from '../preference-storage';
import { en } from './en';
import { zhCN } from './zh-CN';
import { zhTW } from './zh-TW';

export const LOCALES = ['zh-CN', 'zh-TW', 'en'] as const;
export type WebLocale = (typeof LOCALES)[number];

export const MESSAGES: Record<WebLocale, Record<string, string>> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en,
};

/** localStorage 中的界面语言偏好键（与扩展设置互不影响）。 */
export const LOCALE_STORAGE_KEY = 'umm:web-locale';

/** 浏览器 languages 标签 → 支持集；zh 系区分繁简（hk/mo/tw → 繁体），其余非中文回落 en。 */
export function detectLocale(navigatorLanguage: string): WebLocale {
  const tag = navigatorLanguage.trim().toLowerCase();
  if (tag.startsWith('zh')) {
    if (/^zh-(tw|hk|mo|hant)/.test(tag)) return 'zh-TW';
    return 'zh-CN';
  }
  return 'en';
}

/** 存储不可用时返回 null（走浏览器语言检测），绝不抛错。 */
export function loadStoredLocale(storage?: PreferenceStorage | null): WebLocale | null {
  const raw = readPreference(LOCALE_STORAGE_KEY, storage);
  return raw !== null && (LOCALES as readonly string[]).includes(raw) ? (raw as WebLocale) : null;
}

export function storeLocale(locale: WebLocale, storage?: PreferenceStorage | null): void {
  writePreference(LOCALE_STORAGE_KEY, locale, storage);
}
