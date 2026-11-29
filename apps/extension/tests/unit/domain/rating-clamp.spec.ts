import { test, expect } from '@playwright/test';
import { clampRating10 } from '@umm/domain/record/rating-clamp';
import { Utils } from '@/libraries/utils';

/**
 * 评分钳制（Phase 7 迁移钉）：实现下沉 `@umm/domain/record/rating-clamp`，
 * app 侧 `Utils.clampRating10` 为同一函数委托。本 spec 钉**逐字行为**（含
 * 负数/NaN 归零、**整数档四舍五入**（2026-10-11 设计裁定：评分为整数 0–10，
 * 原 0.5 步长退役）、10 上限），并显式断言「两个入口是同一实现」（防未来某侧
 * 私自漂移）。
 */

const CASES: Array<[input: unknown, expected: number]> = [
  [0, 0],
  [-3, 0],
  [Number.NaN, 0],
  [Number.POSITIVE_INFINITY, 0],
  ['abc', 0],
  [8, 8],
  [8.2, 8],
  [8.3, 8],
  [8.5, 9],
  [9.76, 10],
  [10, 10],
  [12, 10],
  ['7.5', 8],
  [7.25, 7],
];

test.describe('评分钳制（域侧唯一实现 + Utils 委托）', () => {
  test('逐字行为表全数一致', () => {
    for (const [input, expected] of CASES) {
      expect(clampRating10(input), String(input)).toBe(expected);
    }
  });

  test('app 侧 Utils.clampRating10 与域实现为同一函数（防双实现漂移）', () => {
    expect(Utils.clampRating10).toBe(clampRating10);
  });
});
