import { test, expect } from '@playwright/test';
import { MarkDef } from '@umm/domain/marks/mark-def';
import { MediaId } from '@umm/domain/identity/media-id';

test.describe('MarkDef — 用户标注定义（P4 收尾）', () => {
  test('create：生成 id 与 createdAt；name/color 归一（trim）', () => {
    const def = MarkDef.create({ name: '  年度最佳  ', color: ' #abc ' });
    expect(def.name).toBe('年度最佳');
    expect(def.color).toBe('#abc');
    expect(MediaId.fromString(def.id.toString())).not.toBeNull();
    expect(Number.isNaN(Date.parse(def.createdAt))).toBe(false);
    expect(Object.isFrozen(def)).toBe(true);
  });

  test('create：非法输入一律拒绝（空名 / 超长 / 控制字符 / 空色）', () => {
    expect(() => MarkDef.create({ name: '   ' })).toThrow(RangeError);
    expect(() => MarkDef.create({ name: 'a'.repeat(33) })).toThrow(RangeError);
    expect(() => MarkDef.create({ name: 'two\nlines' })).toThrow(RangeError);
    expect(() => MarkDef.create({ name: 'ok', color: '  ' })).toThrow(RangeError);
  });

  test('fromSnapshot：合法往返保真；非法值返回 null（边界口径）', () => {
    const def = MarkDef.create({ name: '待重看', color: '#8b5cf6' });
    const back = MarkDef.fromSnapshot(def.toSnapshot());
    expect(back?.name).toBe('待重看');
    expect(back?.color).toBe('#8b5cf6');
    expect(back?.equals(def)).toBe(true);

    expect(MarkDef.fromSnapshot({ id: 'has space', name: 'x', createdAt: 'x' })).toBeNull();
    expect(MarkDef.fromSnapshot({ id: 'ok-id', name: '  ', createdAt: 'x' })).toBeNull();
  });

  test('withName / withColor：同值幂等、异值返回新实例且保持身份', () => {
    const def = MarkDef.create({ name: '收藏' });
    expect(def.withName('收藏')).toBe(def);
    expect(def.withColor(undefined)).toBe(def);

    const renamed = def.withName('压箱底');
    expect(renamed).not.toBe(def);
    expect(renamed.equals(def)).toBe(true);
    expect(renamed.createdAt).toBe(def.createdAt);
    expect(def.name).toBe('收藏');

    const colored = renamed.withColor('#f59e0b');
    expect(colored.color).toBe('#f59e0b');
    expect(colored.withColor(undefined).color).toBeUndefined();
  });

  test('颜色必须是 hex（#rgb/#rrggbb）：任意文本会让 color-mix 静默失效', () => {
    expect(MarkDef.create({ name: 'a', color: '#abc' }).color).toBe('#abc');
    expect(MarkDef.create({ name: 'a', color: '#AABBCC' }).color).toBe('#AABBCC');
    for (const bad of ['red', 'violet', 'not-a-color', '#12', '#12345', 'rgb(1,2,3)', 'url(x)']) {
      expect(() => MarkDef.create({ name: 'a', color: bad }), bad).toThrow(RangeError);
    }
    const def = MarkDef.create({ name: 'a', color: '#111111' });
    expect(() => def.withColor('red')).toThrow(RangeError);
    expect(def.withColor('#222222').color).toBe('#222222');
  });
});
