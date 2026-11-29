import { test, expect } from '@playwright/test';
import { MediaId } from '@umm/domain/identity/media-id';

test.describe('MediaId — 内部稳定标识（P4-1）', () => {
  test('generate：UUIDv4 形态且每次唯一', () => {
    const a = MediaId.generate();
    const b = MediaId.generate();
    expect(a.toString()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(a.equals(b)).toBe(false);
  });

  test('fromString：合法值还原且相等；前后空白归一', () => {
    const raw = '15fa9244-539c-4a22-9421-63d7a1130299';
    const id = MediaId.fromString(`  ${raw}  `);
    expect(id?.toString()).toBe(raw);
    const again = MediaId.fromString(raw);
    expect(again).not.toBeNull();
    expect(id?.equals(again as MediaId)).toBe(true);
  });

  test('fromString：非法值拒绝（空 / 超长 / 含内部空白）', () => {
    expect(MediaId.fromString('')).toBeNull();
    expect(MediaId.fromString('   ')).toBeNull();
    expect(MediaId.fromString('a'.repeat(65))).toBeNull();
    expect(MediaId.fromString('has space')).toBeNull();
  });

  test('不可变：实例被冻结', () => {
    expect(Object.isFrozen(MediaId.generate())).toBe(true);
  });
});
