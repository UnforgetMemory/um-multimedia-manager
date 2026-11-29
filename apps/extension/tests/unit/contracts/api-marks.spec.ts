import { test, expect } from '@playwright/test';
import {
  markColorSchema,
  markCreateRequestSchema,
  markNameSchema,
  markUpdateRequestSchema,
  setMediaMarksRequestSchema,
} from '@umm/contracts/api-marks';

test.describe('Marks API 契约（@umm/contracts/api-marks · ADR-032 MD-1）', () => {
  test('名称/颜色：单行短文本（域 MarkDef 同口径——空/超长/控制字符拒）', () => {
    expect(markNameSchema.safeParse('诺兰导演').success).toBe(true);
    expect(markNameSchema.safeParse('x'.repeat(32)).success).toBe(true);
    expect(markNameSchema.safeParse('x'.repeat(33)).success).toBe(false);
    expect(markNameSchema.safeParse('').success).toBe(false);
    expect(markNameSchema.safeParse('两\n行').success).toBe(false);
    expect(markNameSchema.safeParse('制表\t符').success).toBe(false);
    expect(markColorSchema.safeParse('#3b82f6').success).toBe(true);
    expect(markColorSchema.safeParse('x'.repeat(33)).success).toBe(false);
    // 颜色格式：只收 hex（任意文本会让 UI 的 color-mix 静默失效）
    expect(markColorSchema.safeParse('#abc').success).toBe(true);
    expect(markColorSchema.safeParse('#AABBCC').success).toBe(true);
    for (const bad of ['red', 'violet', '#12', '#12345', 'rgb(1,2,3)', 'not-a-color']) {
      expect(markColorSchema.safeParse(bad).success, bad).toBe(false);
    }
    // 基式本身不接受 null——nullable 属于请求 schema 的包装层（见下 create/update）。
    expect(markColorSchema.safeParse(null).success).toBe(false);
    // 颜色格式：只收 hex（任意文本会让 UI 的 color-mix 静默失效）
    expect(markColorSchema.safeParse('#abc').success).toBe(true);
    expect(markColorSchema.safeParse('#AABBCC').success).toBe(true);
    for (const bad of ['red', 'violet', '#12', '#12345', 'rgb(1,2,3)', 'not-a-color']) {
      expect(markColorSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  test('create：name 必填；color 缺省/null 均合法', () => {
    expect(markCreateRequestSchema.safeParse({ name: '甲' }).success).toBe(true);
    expect(markCreateRequestSchema.safeParse({ name: '甲', color: '#fff' }).success).toBe(true);
    expect(markCreateRequestSchema.safeParse({ name: '甲', color: null }).success).toBe(true);
    expect(markCreateRequestSchema.safeParse({}).success).toBe(false);
    expect(markCreateRequestSchema.safeParse({ name: '甲', extra: 1 }).success).toBe(true); // 未知道剥离
  });

  test('update：两键均可缺席；空对象合法（无改动请求）', () => {
    expect(markUpdateRequestSchema.safeParse({}).success).toBe(true);
    expect(markUpdateRequestSchema.safeParse({ name: '新名' }).success).toBe(true);
    expect(markUpdateRequestSchema.safeParse({ color: null }).success).toBe(true);
    expect(markUpdateRequestSchema.safeParse({ name: '' }).success).toBe(false);
  });

  test('setMediaMarks：markIds 数组（≤64）；空数组 = 清空（合法）', () => {
    expect(setMediaMarksRequestSchema.safeParse({ markIds: [] }).success).toBe(true);
    expect(setMediaMarksRequestSchema.safeParse({ markIds: ['a', 'b'] }).success).toBe(true);
    expect(
      setMediaMarksRequestSchema.safeParse({
        markIds: Array.from({ length: 65 }, (_, i) => `m${i}`),
      }).success,
    ).toBe(false);
    expect(setMediaMarksRequestSchema.safeParse({ markIds: [1] }).success).toBe(false);
    expect(setMediaMarksRequestSchema.safeParse({}).success).toBe(false);
  });
});
