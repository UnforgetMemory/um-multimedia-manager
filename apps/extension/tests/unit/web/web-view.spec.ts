import { test, expect } from '@playwright/test';
import { VIEW_STORAGE_KEY, VIEWS, loadStoredView, storeView, type WebView } from '@umm/web/view';

/**
 * 视图偏好持久化（`apps/web/src/view.ts`）。
 *
 * 行为对齐语言/主题：只认已知值（脏数据回落 null → App 用 'movies'），写入走固定键。
 */
function fakeStorage(
  initial: Record<string, string> = {},
): Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'> {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test.describe('视图偏好', () => {
  test('未知值/无值回落 null（由 App 决定默认视图）', () => {
    expect(loadStoredView(fakeStorage())).toBeNull();
    expect(loadStoredView(fakeStorage({ [VIEW_STORAGE_KEY]: 'gallery' }))).toBeNull();
    expect(loadStoredView(fakeStorage({ [VIEW_STORAGE_KEY]: 'nope' }))).toBeNull();
  });

  test('已知视图可读回（movies / records / warehouse）', () => {
    for (const view of VIEWS) {
      const storage = fakeStorage();
      storeView(view, storage);
      expect(loadStoredView(storage)).toBe(view);
    }
  });

  test('写入使用固定键名 umm:web-view', () => {
    const storage = fakeStorage();
    storeView('records', storage);
    expect(storage.getItem(VIEW_STORAGE_KEY)).toBe('records');
    expect(VIEW_STORAGE_KEY).toBe('umm:web-view');
  });

  test('storeView 只接受 WebView（类型面收窄，运行期不写 gallery）', () => {
    const storage = fakeStorage();
    const view: WebView = 'records';
    storeView(view, storage);
    expect(loadStoredView(storage)).toBe('records');
    expect(VIEWS.includes('gallery' as WebView)).toBe(false);
  });
});
