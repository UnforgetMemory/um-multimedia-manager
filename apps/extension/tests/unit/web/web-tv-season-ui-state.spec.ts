import { expect, test } from '@playwright/test';
import {
  prunedSeasonState,
  readSeasonState,
  seasonKey,
  writeSeasonState,
  type SeasonKeyedState,
} from '@umm/web/movies/tv-season-ui-state';

/**
 * 季编辑器 UI 状态按季号记忆（而不是数组索引）。
 *
 * 缺陷复现路径：季 [1,2,3] 时把「第 3 季」展开到第 2 页（旧实现 key=索引 2）；
 * 删除第 1 季后索引前移，第 3 季变成索引 1 —— 旧实现会让「第 2 季」继承第 3 季的状态。
 */
test.describe('季编辑器 UI 状态键', () => {
  test('seasonKey：按季号；缺失视为 0（特别篇）', () => {
    expect(seasonKey({ number: 1 })).toBe('1');
    expect(seasonKey({ number: 0 })).toBe('0');
    expect(seasonKey({})).toBe('0');
  });

  test('删除一季后：状态跟随季号而非索引（关键回归）', () => {
    const before = [{ number: 1 }, { number: 2 }, { number: 3 }] as const;
    let expanded: SeasonKeyedState<boolean> = {};
    let pages: SeasonKeyedState<number> = {};
    // 只展开第 3 季，并翻到第 2 页
    expanded = writeSeasonState(expanded, before[2]!, true);
    pages = writeSeasonState(pages, before[2]!, 2);

    const after = before.filter((season) => season.number !== 1); // 删除第 1 季
    expanded = prunedSeasonState(expanded, after);
    pages = prunedSeasonState(pages, after);

    // 第 3 季仍是展开在第 2 页（旧实现会错位到第 2 季）
    expect(readSeasonState(expanded, { number: 3 })).toBe(true);
    expect(readSeasonState(pages, { number: 3 })).toBe(2);
    expect(readSeasonState(expanded, { number: 2 })).toBeUndefined();
    expect(readSeasonState(pages, { number: 2 })).toBeUndefined();
    expect(readSeasonState(expanded, { number: 1 }), '已删季状态被丢弃').toBeUndefined();
  });

  test('新增季（含特别篇沉底排序）：既有季状态不受影响', () => {
    let expanded: SeasonKeyedState<boolean> = {};
    const seasons = [{ number: 1 }, { number: 2 }] as const;
    expanded = writeSeasonState(expanded, seasons[1]!, true);

    // addSeason：追加 number=3 并 sort；addSpecial：number=0 且排在最后
    const grown = [{ number: 1 }, { number: 2 }, { number: 3 }];
    expanded = prunedSeasonState(expanded, grown);
    expect(readSeasonState(expanded, { number: 2 })).toBe(true);
    expect(readSeasonState(expanded, { number: 3 })).toBeUndefined();

    // 特别篇（number=0）排在末尾：不影响正片季的键
    const withSpecial = [...grown, { number: 0 }];
    expanded = prunedSeasonState(expanded, withSpecial);
    expect(readSeasonState(expanded, { number: 2 })).toBe(true);
    expect(readSeasonState(expanded, { number: 0 })).toBeUndefined();
  });

  test('prunedSeasonState：不修改入参，返回新对象（响应式触发依赖）', () => {
    const state: SeasonKeyedState<number> = { '1': 2, '9': 5 };
    const pruned = prunedSeasonState(state, [{ number: 1 }]);
    expect(pruned).toEqual({ '1': 2 });
    expect(state, '入参不被改动').toEqual({ '1': 2, '9': 5 });
    expect(pruned).not.toBe(state);
  });

  test('writeSeasonState：不同季互不覆盖；同季覆盖', () => {
    let state: SeasonKeyedState<boolean> = {};
    state = writeSeasonState(state, { number: 1 }, true);
    state = writeSeasonState(state, { number: 2 }, true);
    expect(state).toEqual({ '1': true, '2': true });
    state = writeSeasonState(state, { number: 2 }, false);
    expect(state).toEqual({ '1': true, '2': false });
  });
});
