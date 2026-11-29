/**
 * content i18n 语言的「钉住 + 还原」测试助手。
 *
 * 背景（X128）：`currentLocale` 是模块级单例，同一 Playwright worker 里的 spec
 * 共享它。任何改动若没有还原，后续 spec 就会看到上一个 spec 的语言——表现为
 * 「全量偶发红、单跑必过」，很容易被误判成负载抖动。
 *
 * 既有还原写法是 `localStorage.setItem('umm:locale', 'zh-CN') + initI18nSync()`，
 * 它依赖**当前生效的那份** localStorage：多个 spec 用 `defineGlobal` 换过自己的
 * jsdom window 之后，还原可能落到别的实例上，等于没还原。这里改为直接操作单例
 * （`setContentLocale`），不依赖任何全局桩。
 */
import { getLocale, setContentLocale } from '@/entrypoints/content/i18n';

/** 在当前语言下执行 `fn`，无论成功失败都还原（同步版）。 */
export function withContentLocale<T>(locale: string, fn: () => T): T {
  const previous = setContentLocale(locale);
  try {
    return fn();
  } finally {
    setContentLocale(previous);
  }
}

/** 在当前语言下执行 `fn`，无论成功失败都还原（异步版）。 */
export async function withContentLocaleAsync<T>(locale: string, fn: () => Promise<T>): Promise<T> {
  const previous = setContentLocale(locale);
  try {
    return await fn();
  } finally {
    setContentLocale(previous);
  }
}

/**
 * 钉住语言并返回还原函数（适合 `beforeEach` 里钉、`afterEach` 里还原）。
 *
 * ```ts
 * let restore = () => {};
 * test.beforeEach(() => { restore = pinContentLocale('zh-CN'); });
 * test.afterEach(() => restore());
 * ```
 */
export function pinContentLocale(locale: string): () => void {
  const previous = setContentLocale(locale);
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    setContentLocale(previous);
  };
}

/** 当前语言（测试里断言「还原成功」用）。 */
export function currentContentLocale(): string {
  return getLocale();
}
