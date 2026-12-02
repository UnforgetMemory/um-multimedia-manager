/**
 * Early shell must not ship the full content dictionaries (ADR-114): the tiny
 * subtitle map is generated from `douban.loading.*` and pinned to the canonical
 * locale files here, so a translation change cannot silently drift.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { STORAGE_KEYS } from '@/libraries/config';
import enUS from '@/entrypoints/content/i18n/locales/en-US';
import zhCN from '@/entrypoints/content/i18n/locales/zh-CN';
import zhHK from '@/entrypoints/content/i18n/locales/zh-HK';
import zhTW from '@/entrypoints/content/i18n/locales/zh-TW';
import { EARLY_SUBTITLES } from '@/entrypoints/content/i18n/early-subtitles';

const LOCALES = { 'en-US': enUS, 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW } as const;

test('早期字幕表与完整词典逐键逐值一致', () => {
  for (const [locale, dict] of Object.entries(LOCALES)) {
    const loadingKeys = Object.keys(dict).filter((key) => key.startsWith('douban.loading.'));
    expect(Object.keys(EARLY_SUBTITLES[locale as keyof typeof EARLY_SUBTITLES]).sort()).toEqual(
      loadingKeys.sort(),
    );
    expect(loadingKeys.length, `${locale} loading keys`).toBe(31);
    for (const key of loadingKeys) {
      expect(EARLY_SUBTITLES[locale as keyof typeof EARLY_SUBTITLES][key], `${locale} ${key}`).toBe(
        (dict as Record<string, string>)[key],
      );
    }
  }
});

test('早期入口不再 import 完整 content i18n，语言存储键等值钉住', () => {
  const source = readFileSync('src/scenario/douban/early.ts', 'utf8');
  expect(source).not.toMatch(/(?:from|import)\s*['"]@\/entrypoints\/content\/i18n['"]/);
  expect(source).toContain("const LANGUAGE_STORAGE_KEY = 'language';");
  expect(STORAGE_KEYS.LANGUAGE).toBe('language');
});
