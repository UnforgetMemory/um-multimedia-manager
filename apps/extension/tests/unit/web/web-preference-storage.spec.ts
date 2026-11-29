import { expect, test } from '@playwright/test';
import {
  readPreference,
  writePreference,
  type PreferenceStorage,
} from '@umm/web/preference-storage';
import { loadStoredTheme, storeTheme, THEME_STORAGE_KEY } from '@umm/web/theme';
import { loadStoredView, storeView, VIEW_STORAGE_KEY } from '@umm/web/view';
import { loadStoredLocale, storeLocale, LOCALE_STORAGE_KEY } from '@umm/web/locales';

/**
 * 偏好存储的容错。
 *
 * 真实风险：`localStorage` 在 Safari 无痕 / 「阻止所有 Cookie」/ 企业策略下**连 getItem
 * 都抛 SecurityError**；`main.ts` 在 `mount()` 之前就 `loadStoredTheme()` —— 一旦抛错整个
 * 应用不挂载，用户看到白屏。这类故障只在特定浏览器设置下出现，本地开发永远看不到。
 */
function throwingStorage(): PreferenceStorage {
  return {
    getItem: () => {
      throw new Error('SecurityError: The operation is insecure.');
    },
    setItem: () => {
      throw new Error('SecurityError: The operation is insecure.');
    },
  };
}

function memoryStorage(seed: Record<string, string> = {}): PreferenceStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

test.describe('偏好存储容错', () => {
  test('storage 抛错时 read/write 都不抛，读返回 null、写返回 false', () => {
    const storage = throwingStorage();
    expect(() => readPreference('k', storage)).not.toThrow();
    expect(readPreference('k', storage)).toBeNull();
    expect(writePreference('k', 'v', storage)).toBe(false);
  });

  test('storage 为 null（不可用）时同样安全', () => {
    expect(readPreference('k', null)).toBeNull();
    expect(writePreference('k', 'v', null)).toBe(false);
  });

  test('三段偏好读写在抛错存储上全部回落默认值（白屏根因已消除）', () => {
    const storage = throwingStorage();
    // 主题：总是有值，回落 auto
    expect(() => loadStoredTheme(storage)).not.toThrow();
    expect(loadStoredTheme(storage)).toBe('auto');
    expect(() => storeTheme('dark', storage)).not.toThrow();

    // 语言：无偏好 → null（调用方走浏览器语言检测）
    expect(() => loadStoredLocale(storage)).not.toThrow();
    expect(loadStoredLocale(storage)).toBeNull();
    expect(() => storeLocale('en', storage)).not.toThrow();

    // 视图：无偏好 → null（调用方走默认视图）
    expect(() => loadStoredView(storage)).not.toThrow();
    expect(loadStoredView(storage)).toBeNull();
    expect(() => storeView('records', storage)).not.toThrow();
  });

  test('正常存储：读写往返与垃圾值处理不变', () => {
    const storage = memoryStorage();

    // 主题
    expect(loadStoredTheme(storage), '默认 auto').toBe('auto');
    storeTheme('dark', storage);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(loadStoredTheme(storage)).toBe('dark');
    storage.data.set(THEME_STORAGE_KEY, 'purple');
    expect(loadStoredTheme(storage), '垃圾值回落 auto').toBe('auto');

    // 语言
    expect(loadStoredLocale(storage), '无偏好 null').toBeNull();
    storeLocale('zh-TW', storage);
    expect(loadStoredLocale(storage)).toBe('zh-TW');
    storage.data.set(LOCALE_STORAGE_KEY, 'fr');
    expect(loadStoredLocale(storage), '不支持的语言 → null').toBeNull();

    // 视图
    expect(loadStoredView(storage)).toBeNull();
    storeView('records', storage);
    expect(storage.data.get(VIEW_STORAGE_KEY)).toBe('records');
    expect(loadStoredView(storage)).toBe('records');
    storage.data.set(VIEW_STORAGE_KEY, 'gallery');
    expect(loadStoredView(storage), 'gallery 不持久化').toBeNull();
  });

  test('配额用尽（setItem 抛）时写入返回 false 且不影响读取', () => {
    const storage: PreferenceStorage = {
      getItem: () => 'dark',
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(writePreference('k', 'v', storage)).toBe(false);
    expect(readPreference('k', storage)).toBe('dark');
    expect(loadStoredTheme(storage), '已存的值仍能读到').toBe('dark');
  });
});
