import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { MarkExistsError, SqliteMarkRepository } from '@umm/database/marks-repository';
import type { MarkDefSnapshot } from '@umm/domain/marks/mark-def';

function freshRepo() {
  const db = openDatabase(':memory:');
  migrate(db);
  return { db, repo: new SqliteMarkRepository(db) };
}

const mark = (
  id: string,
  name: string,
  color?: string,
  createdAt = '2026-10-16T12:00:00.000Z',
): MarkDefSnapshot => ({
  id,
  name,
  ...(color === undefined ? {} : { color }),
  createdAt,
});

test.describe('SqliteMarkRepository（@umm/database · ADR-032 MD-1；marks v4）', () => {
  test('insert → findById 往返；color 缺省落库为缺席键', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '诺兰导演'));
    repo.insertMark(mark('m2', '雨天适宜', '#3b82f6'));

    expect(repo.findMarkById('m1')).toEqual({
      id: 'm1',
      name: '诺兰导演',
      createdAt: '2026-10-16T12:00:00.000Z',
    });
    expect(repo.findMarkById('m2')?.color).toBe('#3b82f6');
    expect(repo.findMarkById('nope')).toBeNull();
    db.close();
  });

  test('insert 主键冲突 → MarkExistsError（不静默覆盖）', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '甲'));
    expect(() => repo.insertMark(mark('m1', '乙'))).toThrow(MarkExistsError);
    expect(repo.findMarkById('m1')?.name).toBe('甲');
    db.close();
  });

  test('listMarksWithUsage：创建序 + LEFT JOIN 计数（零使用也列）', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '甲', undefined, '2026-10-16T12:00:00.000Z'));
    repo.insertMark(mark('m2', '乙', undefined, '2026-10-16T13:00:00.000Z'));
    repo.setMediaMarks('media-1', ['m1'], '2026-10-16T14:00:00.000Z');
    repo.setMediaMarks('media-2', ['m1', 'm2'], '2026-10-16T14:00:00.000Z');

    const list = repo.listMarksWithUsage();
    expect(list.map((entry) => entry.mark.id)).toEqual(['m1', 'm2']); // 创建序
    expect(list.map((entry) => entry.usageCount)).toEqual([2, 1]);
    db.close();
  });

  test('updateMark：整体替换 name/color；不存在返回 false', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '旧名', '#111111'));
    expect(repo.updateMark(mark('m1', '新名', '#222222'))).toBe(true);
    expect(repo.findMarkById('m1')).toEqual({
      id: 'm1',
      name: '新名',
      color: '#222222',
      createdAt: '2026-10-16T12:00:00.000Z',
    });
    expect(repo.updateMark(mark('ghost', 'x'))).toBe(false);
    db.close();
  });

  test('deleteMark：级联删链接；不存在返回 false', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '甲'));
    repo.insertMark(mark('m2', '乙'));
    repo.setMediaMarks('media-1', ['m1', 'm2'], '2026-10-16T14:00:00.000Z');

    expect(repo.deleteMark('m1')).toBe(true);
    expect(repo.findMarkById('m1')).toBeNull();
    expect(repo.marksFor('media-1').map((m) => m.id)).toEqual(['m2']); // 级联
    expect(repo.deleteMark('m1')).toBe(false);
    expect(repo.deleteMark('m2')).toBe(true);
    expect(repo.marksFor('media-1')).toEqual([]);
    db.close();
  });

  test('marksFor：JOIN 按名称序（SQLite BINARY = UTF-8 字节序；拼音排序属 UI 层议题）', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '周'));
    repo.insertMark(mark('m2', '甲'));
    repo.setMediaMarks('media-1', ['m1', 'm2'], '2026-10-16T14:00:00.000Z');
    // BINARY：周(U+5468) < 甲(U+7532)。Web chips 可localeCompare 细化。
    expect(repo.marksFor('media-1').map((m) => m.name)).toEqual(['周', '甲']);
    expect(repo.marksFor('media-ghost')).toEqual([]);
    db.close();
  });

  test('setMediaMarks：diff 增删 + 幂等重 set（空 diff）', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '甲'));
    repo.insertMark(mark('m2', '乙'));
    repo.insertMark(mark('m3', '丙'));

    const first = repo.setMediaMarks('media-1', ['m1', 'm2'], '2026-10-16T14:00:00.000Z');
    expect(first).toEqual({ added: ['m1', 'm2'], removed: [] });

    const again = repo.setMediaMarks('media-1', ['m1', 'm2'], '2026-10-16T15:00:00.000Z');
    expect(again).toEqual({ added: [], removed: [] }); // 幂等——无变化

    const swap = repo.setMediaMarks('media-1', ['m2', 'm3'], '2026-10-16T16:00:00.000Z');
    expect(swap.added).toEqual(['m3']);
    expect(swap.removed).toEqual(['m1']);
    // BINARY：丙(U+4E19) < 乙(U+4E59)。
    expect(repo.marksFor('media-1').map((m) => m.id)).toEqual(['m3', 'm2']);
    db.close();
  });

  test('setMediaMarks：不同主体互不干扰', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '甲'));
    repo.setMediaMarks('media-1', ['m1'], '2026-10-16T14:00:00.000Z');
    repo.setMediaMarks('media-2', [], '2026-10-16T14:00:00.000Z');
    expect(repo.marksFor('media-1').map((m) => m.id)).toEqual(['m1']);
    expect(repo.marksFor('media-2')).toEqual([]);
    db.close();
  });

  test('mediaIdsForMark：删除前给出受影响媒体（排序稳定），删除后为空', () => {
    const { db, repo } = freshRepo();
    repo.insertMark(mark('m1', '甲'));
    repo.insertMark(mark('m2', '乙'));
    repo.setMediaMarks('media-b', ['m1'], '2026-10-16T14:00:00.000Z');
    repo.setMediaMarks('media-a', ['m1', 'm2'], '2026-10-16T14:00:00.000Z');

    expect(repo.mediaIdsForMark('m1')).toEqual(['media-a', 'media-b']);
    expect(repo.mediaIdsForMark('m2')).toEqual(['media-a']);
    repo.deleteMark('m1');
    expect(repo.mediaIdsForMark('m1')).toEqual([]);
    db.close();
  });

  test('幂等登记保留窗口：插入标注时清理过期 mark_operation', () => {
    const { db, repo } = freshRepo();
    const expired = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO mark_operation (operation_id, mark_id, created_at) VALUES (?, ?, ?)',
    ).run('mark-op-expired', 'old-mark', expired);
    const now = new Date().toISOString();
    repo.insertMark(mark('m-current', '当前标注', undefined, now), 'mark-op-current');
    const rows = (
      db.prepare('SELECT operation_id FROM mark_operation ORDER BY operation_id').all() as Array<{
        operation_id: string;
      }>
    ).map((row) => row.operation_id);
    expect(rows).toContain('mark-op-current');
    expect(rows).not.toContain('mark-op-expired');
    db.close();
  });
});
