import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Settings-tab save-race locks.
 *
 * The SFCs are not compilable by this runner (precedent:
 * options-query-feedback.spec.ts), so the component-side contracts are asserted
 * on source fixtures:
 * 1. SettingsTab must give each watched source its own debounce slot — one
 *    shared timer lets the second toggle cancel the first pending save;
 * 2. SettingsTab unmount must flush pending saves instead of dropping them;
 * 3. the cross-tab storage mirror (listener + re-entrancy window) lives in the
 *    shared useStorageMirror composable, not in per-tab copies — SettingsTab's
 *    watchers must read the composable's window instead of a local counter.
 *    The window's behaviour (echo suppression inside the settle window, exact
 *    listener teardown, area/key filtering) is behaviour-pinned in
 *    use-storage-mirror.spec.ts, which is the authority for this race.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = (rel: string): string => fs.readFileSync(path.resolve(HERE, '../../src', rel), 'utf8');

const SETTINGS = SRC('entrypoints/options/tabs/SettingsTab.vue');
const WEBDAV = SRC('entrypoints/options/tabs/sync/WebDAVTab.vue');
const LOCAL_MIRROR = SRC('entrypoints/options/tabs/sync/LocalMirrorTab.vue');
const MIRROR = SRC('feature/composables/use-storage-mirror.ts');

test.describe('SettingsTab per-source debounce', () => {
  test('no single shared timer variable remains', () => {
    expect(SETTINGS).not.toMatch(/let debounceTimer\b/);
  });

  test('each watcher saves through its own named debounce slot', () => {
    expect(SETTINGS).toContain("debouncedSave('autoSync'");
    expect(SETTINGS).toContain("debouncedSave('debug'");
  });

  test('pending slot replacement clears the older timer', () => {
    // per-key slot bookkeeping: the clear happens before the new set
    const fn = SETTINGS.slice(SETTINGS.indexOf('function debouncedSave'));
    expect(fn).toContain('clearTimeout');
  });

  test('unmount flushes pending saves', () => {
    const unmounted = SETTINGS.slice(SETTINGS.indexOf('onUnmounted('));
    expect(unmounted).toContain('flushPendingSaves');
    const flush = SETTINGS.slice(SETTINGS.indexOf('function flushPendingSaves'));
    expect(flush).toContain('clearTimeout');
    // the flush must actually run the pending fn, not just clear timers
    expect(flush).toMatch(/pendingSaves\.(get|take)/);
  });
});

test.describe('cross-tab storage mirror is shared, not copied per tab', () => {
  test('all three settings surfaces drive useStorageMirror', () => {
    for (const tab of [SETTINGS, WEBDAV, LOCAL_MIRROR]) {
      expect(tab).toContain("from '@/feature/composables/use-storage-mirror'");
      expect(tab).toContain('useStorageMirror(');
    }
  });

  test('no private listener/re-entrancy bookkeeping remains in the tabs', () => {
    for (const tab of [SETTINGS, WEBDAV, LOCAL_MIRROR]) {
      // 私有 syncCount 窗口已退役：窗口只在 composable 里（行为由 use-storage-mirror.spec 锁）
      expect(tab).not.toMatch(/\bsyncCount\b/);
      expect(tab).not.toContain('chrome.storage.onChanged.addListener');
      expect(tab).not.toContain('chrome.storage.onChanged.removeListener');
    }
  });

  test('SettingsTab watchers read the composable sync window instead of a local counter', () => {
    const guards = SETTINGS.match(/mirror\.syncing\(\)/g) ?? [];
    // 两个 watcher（autoSync + debug/logLevel）都必须读窗口，否则跨 tab 应用会反推回存储
    expect(guards.length).toBeGreaterThanOrEqual(2);
  });

  test('the settle window is owned by the composable and settles through nextTick', () => {
    expect(MIRROR).toContain('async');
    expect(MIRROR).toContain('nextTick');
    expect(MIRROR).toContain('syncing');
    // 回声抑制 = 应用窗口内的变更不再 apply（上一次 apply 尚未 settle）
    expect(MIRROR).toMatch(/syncDepth\s*>\s*0/);
  });

  test('WebDAVTab applies incoming values through a typeof check', () => {
    expect(WEBDAV).toContain("typeof v === 'string' ? v : ''");
  });

  test('no blind `as string` casts remain in the storage sync handler', () => {
    expect(WEBDAV).not.toContain('as string');
  });

  test('saveConfig keeps its https pre-check intact', () => {
    expect(WEBDAV).toContain(".url.startsWith('https://')");
  });
});
