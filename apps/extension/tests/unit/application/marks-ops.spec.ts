import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';
import {
  MarkNotFoundError,
  MarksApplicationService,
  UnknownMarkError,
} from '@umm/application/marks-ops';

const T0 = '2026-10-16T12:00:00.000Z';

function fresh() {
  const db = openDatabase(':memory:');
  migrate(db);
  const mediaRepo = new SqliteMediaRepository(db);
  const marksRepo = new SqliteMarkRepository(db);
  return { db, mediaRepo, marksRepo, svc: new MarksApplicationService(marksRepo, mediaRepo) };
}

/** 造一个主体（经媒体仓储直插，绕开手工 CRUD 面）。 */
function seedMedia(mediaRepo: SqliteMediaRepository, id = 'media-1'): void {
  mediaRepo.upsert(
    {
      id,
      kind: 'movie',
      title: '肖申克的救赎',
      status: 2,
      rating: 10,
      genres: [],
      locked: false,
      updatedAt: T0,
    },
    0,
  );
}

test.describe('MarksApplicationService（@umm/application · ADR-032 MD-1）', () => {
  test('createMark：MarkDef 校验——非法名称/颜色抛 RangeError', () => {
    const { svc } = fresh();
    expect(svc.createMark({ name: '诺兰导演' }).name).toBe('诺兰导演');
    expect(svc.createMark({ name: '带色', color: '#3b82f6' }).color).toBe('#3b82f6');
    expect(() => svc.createMark({ name: '' })).toThrow(RangeError);
    expect(() => svc.createMark({ name: 'x'.repeat(33) })).toThrow(RangeError);
    expect(() => svc.createMark({ name: '两\n行' })).toThrow(RangeError);
    expect(() => svc.createMark({ name: 'ok', color: 'x'.repeat(33) })).toThrow(RangeError);
  });

  test('listMarks：定义 + usageCount（零使用也列）', () => {
    const { mediaRepo, svc } = fresh();
    seedMedia(mediaRepo);
    svc.createMark({ name: '甲' });
    svc.createMark({ name: '乙' });
    svc.setMediaMarks('media-1', [svc.listMarks()[0]!.id], T0);

    const list = svc.listMarks();
    expect(list.map((m) => m.name)).toEqual(['甲', '乙']);
    expect(list.map((m) => m.usageCount)).toEqual([1, 0]);
  });

  test('updateMark：改名/改色/清色；不存在 → MarkNotFoundError', () => {
    const { svc } = fresh();
    const created = svc.createMark({ name: '旧名', color: '#111111' });
    expect(svc.updateMark(created.id, { name: '新名' }).name).toBe('新名');
    expect(svc.updateMark(created.id, { name: '新名' }).color).toBe('#111111'); // 缺席键不动
    expect(svc.updateMark(created.id, { color: '#222222' }).color).toBe('#222222');
    expect(svc.updateMark(created.id, { color: null }).color).toBeUndefined(); // null = 清色
    expect(() => svc.updateMark('ghost', { name: 'x' })).toThrow(MarkNotFoundError);
    expect(() => svc.updateMark(created.id, { name: '' })).toThrow(RangeError);
  });

  test('deleteMark：级联清理链接（打标关系随之消失）', () => {
    const { mediaRepo, svc } = fresh();
    seedMedia(mediaRepo);
    const mark = svc.createMark({ name: '甲' });
    svc.setMediaMarks('media-1', [mark.id], T0);
    expect(svc.deleteMark(mark.id)).toEqual({ deleted: true, affectedMediaIds: ['media-1'] });
    expect(svc.marksForMedia('media-1')).toEqual([]);
    expect(svc.deleteMark(mark.id)).toEqual({ deleted: false, affectedMediaIds: [] });
  });

  test('setMediaMarks：三关——media 存在 / markId 全已知 / 事务 diff', () => {
    const { mediaRepo, svc } = fresh();
    seedMedia(mediaRepo);
    const m1 = svc.createMark({ name: '甲' }).id;
    const m2 = svc.createMark({ name: '乙' }).id;

    // 未知 markId → 400 语义（携清单）；media 未动。
    let caught: unknown;
    try {
      svc.setMediaMarks('media-1', [m1, 'ghost-mark'], T0);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(UnknownMarkError);
    expect((caught as UnknownMarkError).unknownIds).toEqual(['ghost-mark']);
    expect(svc.marksForMedia('media-1')).toEqual([]);

    // media 不存在 → 404 语义。
    expect(() => svc.setMediaMarks('media-ghost', [m1], T0)).toThrow(/media not found/);

    // 正常路径 + 幂等重 set（返回按 BINARY 名称序：乙 < 甲）。
    expect(svc.setMediaMarks('media-1', [m1, m2], T0).map((m) => m.name)).toEqual(['乙', '甲']);
    expect(svc.setMediaMarks('media-1', [m2, m1], T0).map((m) => m.name)).toEqual(['乙', '甲']);
    // 输入去重（重复 id 不产生 diff 噪声）。
    expect(svc.setMediaMarks('media-1', [m1, m1], T0).map((m) => m.name)).toEqual(['甲']);
  });

  test('marksForMedia：按名称序（BINARY 字节序；与仓储同口径）', () => {
    const { mediaRepo, svc } = fresh();
    seedMedia(mediaRepo);
    const a = svc.createMark({ name: '周' }).id;
    const b = svc.createMark({ name: '甲' }).id;
    svc.setMediaMarks('media-1', [a, b], T0);
    // BINARY：周(U+5468) < 甲(U+7532)。
    expect(svc.marksForMedia('media-1').map((m) => m.name)).toEqual(['周', '甲']);
    expect(svc.marksForMedia('media-ghost')).toEqual([]);
  });

  test('updateMark 幂等：同 operationId 重放不再改，目标已不存在时按 404 语义抛错', () => {
    const { svc } = fresh();
    const created = svc.createMark({ name: '旧名' });
    const op = 'op-mark-update-spec';
    expect(svc.updateMark(created.id, { name: '新名' }, op).name).toBe('新名');
    // 中途改回旧名，重放同 op → 返回当前值（不重新执行改名）
    svc.updateMark(created.id, { name: '旧名' });
    expect(svc.updateMark(created.id, { name: '新名' }, op).name).toBe('旧名');
    // 不同 op 正常执行
    expect(svc.updateMark(created.id, { name: '第三次' }, 'op-mark-update-other').name).toBe(
      '第三次',
    );
    expect(() => svc.updateMark('ghost', { name: 'x' }, op)).toThrow(MarkNotFoundError);
  });
});
