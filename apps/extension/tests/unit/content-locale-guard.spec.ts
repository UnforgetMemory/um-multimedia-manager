import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  currentContentLocale,
  pinContentLocale,
  withContentLocale,
} from './helpers/content-locale';

/**
 * content i18n 语言的「钉住 + 还原」契约。
 *
 * 背景（X128）：`currentLocale` 是模块级单例，同 worker 的 spec 共享它。某个 spec
 * 把它改成英文却没还原，后续 spec 的中文断言就会看到 `Watched 8` 而不是 `已看 8`——
 * **确定性缺陷，但表现为「全量偶发红、单跑必过」**，很容易被误判成负载抖动。
 * 这里同时钉住两件事：
 * 1. 助手本身真的能还原（含异常路径、重复还原、未知语言抛错）；
 * 2. 仓库里改动 content i18n 语言的 spec 必须走还原机制（静态守卫，防止回退）。
 */
const REPO_ROOT = path.resolve(process.cwd(), '..', '..');
const UNIT_DIR = path.join(REPO_ROOT, 'apps', 'extension', 'tests', 'unit');

test.describe('content i18n 语言助手', () => {
  test('withContentLocale：执行期生效，结束后还原', () => {
    const before = currentContentLocale();
    let inside = '';
    const result = withContentLocale('en-US', () => {
      inside = currentContentLocale();
      return 42;
    });
    expect(inside, '执行期是英文').toBe('en-US');
    expect(result).toBe(42);
    expect(currentContentLocale(), '结束后还原').toBe(before);
  });

  test('withContentLocale：抛出异常也还原（finally 语义）', () => {
    const before = currentContentLocale();
    expect(() =>
      withContentLocale('zh-TW', () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(currentContentLocale(), '异常路径同样还原').toBe(before);
  });

  test('pinContentLocale：幂等还原（重复调用不叠加）', () => {
    const before = currentContentLocale();
    const restore = pinContentLocale('zh-HK');
    expect(currentContentLocale()).toBe('zh-HK');
    restore();
    expect(currentContentLocale()).toBe(before);
    // 第二次调用不应再改（避免把「还原」变成「切回 zh-HK」）
    restore();
    expect(currentContentLocale()).toBe(before);
  });

  test('未知语言直接抛错（拼错的 zh_CN 不会被静默当成默认语言）', () => {
    const before = currentContentLocale();
    expect(() => withContentLocale('zh_CN', () => undefined)).toThrow(RangeError);
    expect(currentContentLocale(), '抛错时不改变现状').toBe(before);
    expect(() => pinContentLocale('xx-YY')).toThrow(/Unknown locale/);
  });

  test('嵌套使用：内层还原到外层设定的语言，而非最初的', () => {
    const before = currentContentLocale();
    const seen: string[] = [];
    withContentLocale('en-US', () => {
      seen.push(currentContentLocale());
      withContentLocale('zh-TW', () => {
        seen.push(currentContentLocale());
      });
      seen.push(currentContentLocale());
    });
    expect(seen).toEqual(['en-US', 'zh-TW', 'en-US']);
    expect(currentContentLocale()).toBe(before);
  });
});

test.describe('静态守卫：改语言的 spec 必须还原', () => {
  /** 递归收集单测文件。 */
  function collect(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collect(full));
      else if (entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
  }

  /** 该 spec 是否通过「非单例途径」改语言（这正是会跨 spec 泄漏的写法）。 */
  function mutatesLocaleViaStorage(src: string): boolean {
    return (
      /setItem\(\s*'umm:locale'/.test(src) ||
      /setItem\(\s*STORAGE_KEYS\.LANGUAGE/.test(src) ||
      /initI18nSync\s*\(/.test(src) ||
      /await\s+initI18n\s*\(\s*\)/.test(src)
    );
  }

  /** 该 spec 是否设过**非默认**语言（只有这类才可能泄漏）。 */
  function setsNonDefaultLocale(src: string): boolean {
    return /'(en-US|zh-TW|zh-HK)'/.test(src);
  }

  /**
   * 该 spec 是否有「落回 zh-CN」的还原机制。
   *
   * 危险的是**留下非 zh-CN 的语言**——那才会让后续 spec 的中文断言看到英文。
   * 只把语言钉在 zh-CN 的 spec 不可能泄漏非默认值，无需还原钩子。
   *
   * 还原写法在仓库里有多种，都是有效的：助手（`withContentLocale` /
   * `pinContentLocale` / `setContentLocale`）、`setItem(<key>, 'zh-CN')`、
   * SSR 的 `setSsrLocale('zh-CN')`、以及 i18n 自身 spec 的
   * `stubChrome('zh-CN')` / `makeChrome('zh-CN')` + `initI18n()`。
   * 共同点是「在收尾位置把语言写回 zh-CN」，故按「收尾块里出现 zh-CN」判定，
   * 而不是枚举每一种函数名（枚举会随新写法漂移）。收尾位置包括 `afterAll` /
   * `afterEach` 钩子，以及测试体内的 `finally`（overlay-mount-failure 就是这种）。
   */
  function restoresZhCn(src: string): boolean {
    if (/pinContentLocale|withContentLocale|setContentLocale/.test(src)) return true;
    return /(afterAll|afterEach|finally)[\s\S]{0,600}?['"]zh-CN['"]/.test(src);
  }

  test('静态断言：所有直接改 content i18n 语言的 spec 都使用还原助手', () => {
    const offenders: string[] = [];
    for (const file of collect(UNIT_DIR)) {
      const src = readFileSync(file, 'utf8');
      // 只改 zh-CN 的 spec 泄漏不了非默认值 → 不在守卫范围。
      if (!mutatesLocaleViaStorage(src) || !setsNonDefaultLocale(src)) continue;
      if (restoresZhCn(src)) continue;
      offenders.push(path.relative(REPO_ROOT, file).replace(/\\/g, '/'));
    }
    expect(
      offenders,
      '这些 spec 直接改语言但没还原：同 worker 后续 spec 会看到错误的语言（X128/X129）。' +
        '改用 tests/unit/helpers/content-locale.ts 的 withContentLocale/pinContentLocale。',
    ).toEqual([]);
  });

  // 门禁自证（bite check）：确保上面的判定真的会咬，而不是恒真通过。
  test('守卫自证：改语言且不还原的假 spec 会被判为违规', () => {
    const bad = `
      import { initI18nSync } from '@/entrypoints/content/i18n';
      test('x', () => { localStorage.setItem('umm:locale', 'en-US'); initI18nSync(); });
    `;
    expect(mutatesLocaleViaStorage(bad), '能识别出「改了语言」').toBe(true);
    expect(setsNonDefaultLocale(bad), '设过非默认语言').toBe(true);
    expect(restoresZhCn(bad), '且判定为没有还原').toBe(false);

    // 只钉 zh-CN 的 spec 不在守卫范围（不可能泄漏非默认值）
    const zhOnly = `
      test.beforeEach(() => { localStorage.setItem('umm:locale', 'zh-CN'); initI18nSync(); });
    `;
    expect(setsNonDefaultLocale(zhOnly), '只钉 zh-CN → 不需要还原').toBe(false);

    const good = `
      import { withContentLocale } from './helpers/content-locale';
      test('x', () => withContentLocale('en-US', () => 1));
    `;
    expect(restoresZhCn(good), '助手写法被接受').toBe(true);

    const legacy = `
      test.afterEach(() => { dom.window.localStorage.setItem(LOCALE_KEY, 'zh-CN'); initI18nSync(); });
    `;
    expect(restoresZhCn(legacy), '既有「落回 zh-CN」写法被接受').toBe(true);

    const chromeRestore = `
      test.afterAll(async () => { defineGlobals({ chrome: stubChrome('zh-CN').chrome }); await initI18n(); });
    `;
    expect(restoresZhCn(chromeRestore), 'i18n spec 的 chrome 桩复位写法被接受').toBe(true);
  });
});
