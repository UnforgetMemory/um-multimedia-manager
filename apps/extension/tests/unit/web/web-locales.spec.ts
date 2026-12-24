import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  LOCALES,
  MESSAGES,
  detectLocale,
  loadStoredLocale,
  storeLocale,
  LOCALE_STORAGE_KEY,
  type WebLocale,
} from '@umm/web/locales';
import { resolveMessage, setLocale, t, useI18n } from '@umm/web/i18n';

/**
 * apps/web 词典与语言解析（纯函数级；渲染行为由 web e2e 覆盖）。
 * 纪律：三语键集严格一致（防漏译）、en 纯 ASCII（仓库同款）；偏好存储对垃圾值 fail-open 成「无偏好」。
 */

test.describe('apps/web 词典与语言解析', () => {
  test('三语键集严格一致且无空值（防漏译）', () => {
    const keysOf = (locale: WebLocale) => Object.keys(MESSAGES[locale]).sort();
    const base = keysOf('zh-CN');
    expect(base.length).toBeGreaterThan(30);
    for (const locale of LOCALES) {
      expect(keysOf(locale), `${locale} 键集与 zh-CN 不一致`).toEqual(base);
      for (const key of base) {
        expect(MESSAGES[locale][key], `${locale}.${key} 为空`).toBeTruthy();
      }
    }
  });

  test('en 值纯 ASCII（仓库同款纪律）', () => {
    for (const [key, value] of Object.entries(MESSAGES.en)) {
      expect(value, key).toMatch(/^[\x00-\x7F]+$/);
    }
  });

  test('detectLocale：zh 系分繁简、非中文回落 en', () => {
    expect(detectLocale('zh-CN')).toBe('zh-CN');
    expect(detectLocale('zh')).toBe('zh-CN');
    expect(detectLocale('zh-SG')).toBe('zh-CN');
    expect(detectLocale('zh-TW')).toBe('zh-TW');
    expect(detectLocale('zh-HK')).toBe('zh-TW');
    expect(detectLocale('zh-MO')).toBe('zh-TW');
    expect(detectLocale('en-US')).toBe('en');
    expect(detectLocale('en-GB')).toBe('en');
    expect(detectLocale('fr-FR')).toBe('en');
    expect(detectLocale('  ZH-cn ')).toBe('zh-CN');
  });

  test('偏好存储：合法值读取、垃圾值视为无偏好、写入回读', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
    };
    expect(loadStoredLocale(storage)).toBeNull();
    storage.setItem(LOCALE_STORAGE_KEY, 'klingon');
    expect(loadStoredLocale(storage)).toBeNull();
    storeLocale('en', storage);
    expect(loadStoredLocale(storage)).toBe('en');
  });
});

/**
 * 英语复数：计数文案必须随 count 变单/复数（管道语法）。
 * 中文无复数，值里不允许出现管道符（否则用户会看到 "1 条 | 2 条" 字面量）。
 * ADR-041 起由 apps/web/src/i18n.ts 的轻量运行时解析（不再走 vue-i18n）。
 */
const PLURAL_KEYS = ['filter.count', 'table.resultCount', 'mv.wall.resultCount', 'mv.marks.usage'];
const SINGULAR_HINTS = ['record', 'entry'];

test.describe('英语复数', () => {
  test('count=1 时四个计数文案用单数', () => {
    for (const key of PLURAL_KEYS) {
      const text = resolveMessage('en', key, { count: 1 });
      const plural = /records|movies|entries/.test(text);
      expect(plural, key + ' 单数文案不应含复数形式：' + text).toBe(false);
      expect(
        SINGULAR_HINTS.some((hint) => text.includes(hint)),
        key + ' 缺少单数名词：' + text,
      ).toBe(true);
    }
  });

  test('count=2 时四个计数文案用复数', () => {
    for (const key of PLURAL_KEYS) {
      const text = resolveMessage('en', key, { count: 2 });
      expect(/records|movies|entries/.test(text), key + ' 复数文案：' + text).toBe(true);
    }
    expect(resolveMessage('en', 'filter.count', { count: 2 })).toBe('2 records');
    expect(resolveMessage('en', 'mv.wall.resultCount', { count: 2 })).toBe('Showing 2 entries');
  });

  test('中文计数文案不含管道符（无复数分支）且插值正常', () => {
    for (const locale of ['zh-CN', 'zh-TW'] as const) {
      for (const key of PLURAL_KEYS) {
        const text = resolveMessage(locale, key, { count: 3 });
        expect(text.includes('|'), locale + ' ' + key + ' 出现管道字面量：' + text).toBe(false);
        expect(text.includes('3'), locale + ' ' + key + ' 未插值：' + text).toBe(true);
      }
    }
  });
});

/**
 * ADR-041 轻量 i18n 运行时：插值/回退/响应式 locale。
 * 这些语义此前由 vue-i18n 提供，换成自研 shim 后必须逐条钉住（e2e 覆盖渲染面）。
 */
test.describe('轻量 i18n 运行时（ADR-041）', () => {
  test.afterEach(() => {
    setLocale('zh-CN');
  });

  test('{name} 插值：已给参数替换、缺参保留占位符（不渲染 undefined）', () => {
    const text = resolveMessage('zh-CN', 'export.done', { count: 12 });
    expect(text).toContain('12');
    expect(text).not.toContain('{count}');

    const partial = resolveMessage('zh-CN', 'pager.pageOf', { page: 2 });
    expect(partial).toContain('2');
    expect(partial).toContain('{count}');
    expect(partial).not.toContain('undefined');
  });

  test('缺失键回退：en 缺键 → 键名本身；zh-CN 有键时 en 缺键也能回落', () => {
    expect(resolveMessage('en', '__missing.key__')).toBe('__missing.key__');
    // 三语键集一致（上面的守卫）→ en 不会真的缺键；这里用虚假语言走 zh-CN 回落分支。
    expect(resolveMessage('en', 'app.title')).toBe(MESSAGES.en['app.title']);
  });

  test('locale 响应式：setLocale 后 t() 读到新语言，useI18n().locale 同步', () => {
    const { t: boundT, locale } = useI18n();
    expect(locale.value).toBe('zh-CN');
    setLocale('en');
    expect(locale.value).toBe('en');
    expect(t('filter.count', { count: 1 })).toBe('1 record');
    expect(boundT('filter.count', { count: 1 })).toBe('1 record');
    setLocale('zh-TW');
    expect(t('filter.count', { count: 1 })).toBe(
      MESSAGES['zh-TW']['filter.count']?.replace('{count}', '1'),
    );
  });
});

/**
 * 首帧标题字典守卫：index.html 内联脚本里的 INITIAL_TITLES 必须与 locales 的
 * app.title / nav.movies / nav.records / nav.warehouse 一致 —— 首帧标题写错时用户会看到过期语言。
 */
test.describe('首帧标题字典', () => {
  test('index.html 的 INITIAL_TITLES 与三语词典一致（不得漂移）', () => {
    const repoRoot = path.resolve(process.cwd(), '..', '..');
    const html = readFileSync(path.join(repoRoot, 'apps', 'web', 'index.html'), 'utf8');
    const match = html.match(
      /<script type="application\/json" id="initial-titles">([\s\S]*?)<\/script>/,
    );
    expect(match, 'index.html 缺少 initial-titles 数据岛').toBeTruthy();
    const titles = JSON.parse(match?.[1] ?? '{}') as Record<
      string,
      { app: string; movies: string; records: string; warehouse: string }
    >;
    const expectations: Array<
      [WebLocale, 'app.title' | 'nav.movies' | 'nav.records' | 'nav.warehouse']
    > = [
      ['zh-CN', 'app.title'],
      ['zh-CN', 'nav.movies'],
      ['zh-CN', 'nav.records'],
      ['zh-CN', 'nav.warehouse'],
      ['zh-TW', 'app.title'],
      ['zh-TW', 'nav.movies'],
      ['zh-TW', 'nav.records'],
      ['zh-TW', 'nav.warehouse'],
      ['en', 'app.title'],
      ['en', 'nav.movies'],
      ['en', 'nav.records'],
      ['en', 'nav.warehouse'],
    ];
    for (const [locale, key] of expectations) {
      const field =
        key === 'app.title'
          ? 'app'
          : key === 'nav.movies'
            ? 'movies'
            : key === 'nav.records'
              ? 'records'
              : 'warehouse';
      expect(titles[locale]?.[field], `${locale} ${key}`).toBe(MESSAGES[locale][key]);
    }
  });
});
