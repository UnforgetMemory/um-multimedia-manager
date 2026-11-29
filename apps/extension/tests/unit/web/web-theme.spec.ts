import { test, expect } from '@playwright/test';
import {
  applyTheme,
  loadStoredTheme,
  resolveTheme,
  storeTheme,
  THEME_STORAGE_KEY,
} from '@umm/web/theme';

/** 主题偏好（纯函数级；渲染与系统联动由 web e2e 覆盖）。 */

test.describe('apps/web 主题偏好', () => {
  test('resolveTheme：auto 跟系统、显式值压过系统', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  test('存储：缺省/垃圾一律 auto（主题总有值，fail-open 到跟随系统）；写入回读', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
    };
    expect(loadStoredTheme(storage)).toBe('auto');
    storage.setItem(THEME_STORAGE_KEY, 'solarized');
    expect(loadStoredTheme(storage)).toBe('auto');
    for (const pref of ['light', 'dark', 'auto'] as const) {
      storeTheme(pref, storage);
      expect(loadStoredTheme(storage)).toBe(pref);
    }
  });

  test('applyTheme：解析结果写根 dataset（light|dark，从不写 auto）', () => {
    const root = { dataset: {} as Record<string, string | undefined> };
    expect(applyTheme('auto', root, true)).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(applyTheme('light', root, true)).toBe('light');
    expect(root.dataset.theme).toBe('light');
  });
});
