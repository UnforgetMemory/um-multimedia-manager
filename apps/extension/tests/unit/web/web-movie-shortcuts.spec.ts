import { test, expect } from '@playwright/test';
import { JSDOM } from 'jsdom';
import { defineGlobal } from '../helpers/global-sandbox';
import { installMoviesShortcuts, isShortcutsHelpShortcut } from '@umm/web/movies/shortcuts';

/**
 * 电影视图快捷键（抽自 MoviesView）：
 * - `/` 聚焦搜索、`n` 打开创建框；
 * - 输入态让位、修饰键不抢占、浮层打开时 `n` 不触发。
 */

const dom = new JSDOM('<!doctype html><html><body><input id="search" /></body></html>', {
  url: 'https://example.com/',
});
defineGlobal('window', dom.window);
defineGlobal('document', dom.window.document);

function setup(overlayOpen = false) {
  const calls = { focusSearch: 0, openCreate: 0 };
  const uninstall = installMoviesShortcuts({
    focusSearch: () => {
      calls.focusSearch += 1;
    },
    openCreate: () => {
      calls.openCreate += 1;
    },
    isOverlayOpen: () => overlayOpen,
  });
  const press = (
    key: string,
    options: Partial<{ target: EventTarget; ctrlKey: boolean }> = {},
  ): KeyboardEvent => {
    const event = new dom.window.KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ctrlKey: options.ctrlKey ?? false,
    });
    (options.target ?? dom.window.document).dispatchEvent(event);
    return event;
  };
  return { calls, press, uninstall };
}

test.describe('电影视图快捷键', () => {
  test('/ 聚焦搜索且阻止默认；n 打开创建框', () => {
    const { calls, press, uninstall } = setup();
    const slash = press('/');
    expect(calls.focusSearch).toBe(1);
    expect(slash.defaultPrevented).toBe(true);
    const n = press('n');
    expect(calls.openCreate).toBe(1);
    expect(n.defaultPrevented).toBe(true);
    uninstall();
  });

  test('输入态与修饰键让位：输入框内打 n / Ctrl+n 都不触发', () => {
    const { calls, press, uninstall } = setup();
    const input = dom.window.document.getElementById('search') as HTMLInputElement;
    press('n', { target: input });
    press('n', { ctrlKey: true });
    expect(calls.openCreate).toBe(0);
    uninstall();
  });

  test('浮层打开时 n 让位（/ 仍可用）', () => {
    const { calls, press, uninstall } = setup(true);
    press('n');
    expect(calls.openCreate).toBe(0);
    press('/');
    expect(calls.focusSearch).toBe(1);
    uninstall();
  });

  test('? 打开帮助的判定：输入态与 Ctrl/Meta/Alt 让位', () => {
    const base = {
      key: '?',
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      target: dom.window.document,
    };
    expect(isShortcutsHelpShortcut(base)).toBe(true);
    expect(isShortcutsHelpShortcut({ ...base, key: '/', shiftKey: true })).toBe(true);
    expect(isShortcutsHelpShortcut({ ...base, key: '/', shiftKey: false })).toBe(false);
    expect(isShortcutsHelpShortcut({ ...base, ctrlKey: true })).toBe(false);
    const input = dom.window.document.getElementById('search');
    expect(isShortcutsHelpShortcut({ ...base, target: input })).toBe(false);
  });
});
