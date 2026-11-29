import { test, expect } from '@playwright/test';
import { initFileSandbox } from './helpers/global-sandbox';
import {
  activePickIndex,
  doc,
  flush,
  live,
  mountBar,
  picks,
  pressKey,
  q,
  setupInterestBarDom,
} from './helpers/interest-bar-fixture';

initFileSandbox();
setupInterestBarDom();

/**
 * Status segmented control (radiogroup + one sliding thumb).
 *
 * interest-bar-hooks.spec.ts covers trigger/save/tags/dismiss; this file pins
 * the selected-state contract: container vars, ARIA, keyboard movement, focus.
 */

test.afterEach(() => {
  for (const bar of [...live]) bar.unmount();
});

test.describe('状态分段控件（radiogroup + thumb）', () => {
  test('同一 box 内的滑块索引随选中项同步', async () => {
    const bar = await mountBar({ status: 3, hasDo: true });
    await bar.open();
    const row = q(bar.root, '.umm-dialog-pickrow');
    const thumb = q(bar.root, '.umm-dialog-pick-thumb');

    expect(row.getAttribute('role')).toBe('radiogroup');
    expect(row.style.getPropertyValue('--umm-pick-count')).toBe('3');
    expect(row.style.getPropertyValue('--umm-pick-index')).toBe('1'); // wish / do / collect
    expect(row.style.getPropertyValue('--umm-pick-thumb-opacity')).toBe('1');
    expect(thumb.getAttribute('aria-hidden')).toBe('true');
    expect(picks(bar).map((el) => el.getAttribute('role'))).toEqual(['radio', 'radio', 'radio']);
    expect(picks(bar).map((el) => el.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(picks(bar).map((el) => el.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);

    picks(bar)[2]!.click();
    await flush();
    expect(row.style.getPropertyValue('--umm-pick-index')).toBe('2');
    expect(activePickIndex(bar)).toBe(2);
    expect(picks(bar).map((el) => el.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
    ]);
    expect(picks(bar).map((el) => el.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
  });

  test('方向键即时选中并移动焦点，Home/End 到首尾，末尾回绕', async () => {
    const bar = await mountBar({ status: 1, hasDo: true });
    await bar.open();
    const row = q(bar.root, '.umm-dialog-pickrow');
    const [wish, doing, collect] = picks(bar);

    wish!.focus();
    pressKey(wish!, 'ArrowRight');
    await flush();
    expect(activePickIndex(bar)).toBe(1);
    expect(doc.activeElement).toBe(doing);
    expect(row.style.getPropertyValue('--umm-pick-index')).toBe('1');

    pressKey(doing!, 'End');
    await flush();
    expect(activePickIndex(bar)).toBe(2);
    expect(doc.activeElement).toBe(collect);

    pressKey(collect!, 'Home');
    await flush();
    expect(activePickIndex(bar)).toBe(0);
    expect(doc.activeElement).toBe(wish);

    pressKey(wish!, 'ArrowLeft'); // 首段向左回绕到末段
    await flush();
    expect(activePickIndex(bar)).toBe(2);
    expect(doc.activeElement).toBe(collect);
  });
});
