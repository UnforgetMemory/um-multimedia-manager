import { test, expect } from '@playwright/test';
import { isEditableTarget, isSearchShortcut } from '@umm/web/keyboard';

/**
 * 搜索快捷键的纯判定（`apps/web/src/keyboard.ts`）：
 * `/` 在空白处聚焦搜索；输入框/可编辑区/组合键里必须让位（斜杠是正常字符）。
 */
type ShortcutEvent = Parameters<typeof isSearchShortcut>[0];

function event(overrides: Partial<ShortcutEvent> = {}): ShortcutEvent {
  return { key: '/', ctrlKey: false, metaKey: false, altKey: false, target: null, ...overrides };
}

function fakeElement(tagName: string, isContentEditable = false): EventTarget {
  return { tagName, isContentEditable } as unknown as EventTarget;
}

test.describe('搜索快捷键判定', () => {
  test('空白处按 / → 触发', () => {
    expect(isSearchShortcut(event())).toBe(true);
  });

  test('输入框 / 文本域 / 下拉 / contenteditable 内按 / → 不触发（让位给打字）', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(isSearchShortcut(event({ target: fakeElement(tag) })), tag).toBe(false);
      expect(isEditableTarget(fakeElement(tag)), tag).toBe(true);
    }
    expect(isSearchShortcut(event({ target: fakeElement('DIV', true) }))).toBe(false);
    expect(isSearchShortcut(event({ target: fakeElement('DIV', false) }))).toBe(true);
  });

  test('带修饰键（Ctrl/Meta/Alt）不抢占', () => {
    expect(isSearchShortcut(event({ ctrlKey: true }))).toBe(false);
    expect(isSearchShortcut(event({ metaKey: true }))).toBe(false);
    expect(isSearchShortcut(event({ altKey: true }))).toBe(false);
  });

  test('其他字符不触发', () => {
    for (const key of ['?', 'k', 'Escape', 'Enter']) {
      expect(isSearchShortcut(event({ key })), key).toBe(false);
    }
  });
});
