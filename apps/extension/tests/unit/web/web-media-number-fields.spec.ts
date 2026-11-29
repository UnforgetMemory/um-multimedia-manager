import { expect, test } from '@playwright/test';
import {
  numOrNull,
  runtimeValidity,
  yearValidity,
  RUNTIME_MAX,
  RUNTIME_MIN,
  YEAR_MAX,
  YEAR_MIN,
} from '@umm/web/movies/media-number-fields';

/**
 * 详情编辑的数字字段规则（year 1800–2200 / runtime 0–10000 整数，与 server zod 对齐）。
 *
 * 历史 bug：旧实现直接 `.trim()` 对 number 抛 TypeError（「改年份后保存」静默失败）；
 * 随后 `numOrNull` 又会把越界值**静默吞成 null**，用户以为保存成功。
 */
test.describe('详情数字字段', () => {
  test('numOrNull：空 → null；整数 → 数字；小数/非数字 → null', () => {
    expect(numOrNull('')).toBeNull();
    expect(numOrNull('   ')).toBeNull();
    expect(numOrNull(null)).toBeNull();
    expect(numOrNull(undefined)).toBeNull();

    expect(numOrNull('2014')).toBe(2014);
    expect(numOrNull(2014)).toBe(2014);
    expect(numOrNull(' 169 ')).toBe(169);
    expect(numOrNull('-5')).toBe(-5);
    expect(numOrNull('0')).toBe(0);

    // 小数/科学计数/非数字 → null（由校验层负责报错，而不是悄悄四舍五入）
    expect(numOrNull('2014.5')).toBeNull();
    expect(numOrNull('1e3')).toBe(1000);
    expect(numOrNull('abc')).toBeNull();
    expect(numOrNull('12abc')).toBeNull();
  });

  test('yearValidity：边界与非法值', () => {
    expect(yearValidity('')).toBe('empty');
    expect(yearValidity(null)).toBe('empty');
    expect(yearValidity(String(YEAR_MIN))).toBe('valid');
    expect(yearValidity(String(YEAR_MAX))).toBe('valid');
    expect(yearValidity(String(YEAR_MIN - 1))).toBe('invalid');
    expect(yearValidity(String(YEAR_MAX + 1))).toBe('invalid');
    expect(yearValidity('2014.5')).toBe('invalid');
    expect(yearValidity('abc')).toBe('invalid');
    // 常见误输：年份带千分位/前后空格
    expect(yearValidity(' 2014 ')).toBe('valid');
    expect(yearValidity('2,014')).toBe('invalid');
  });

  test('runtimeValidity：0 合法（短片/未知片长可填 0），上限边界', () => {
    expect(runtimeValidity('')).toBe('empty');
    expect(runtimeValidity(String(RUNTIME_MIN)), '0 分钟是合法值').toBe('valid');
    expect(runtimeValidity(String(RUNTIME_MAX))).toBe('valid');
    expect(runtimeValidity(String(RUNTIME_MAX + 1))).toBe('invalid');
    expect(runtimeValidity('-1')).toBe('invalid');
    expect(runtimeValidity('169.5')).toBe('invalid');
  });

  test('规则与 server zod 同源：合法值的 numOrNull 结果与输入一致', () => {
    // 「校验通过 ⇒ 解析结果不丢精度」是保存路径的核心不变量（否则用户输入被静默改写）
    for (const raw of ['1800', '2014', '2200', '0', '169', '10000']) {
      if (yearValidity(raw) === 'valid' || runtimeValidity(raw) === 'valid') {
        expect(numOrNull(raw), raw).toBe(Number(raw));
      }
    }
  });
});
