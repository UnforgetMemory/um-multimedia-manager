import { test, expect } from '@playwright/test';
import { openDatabase, type SqliteDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';
import { MediaApplicationService } from '@umm/application/media-ops';
import { MarksApplicationService } from '@umm/application/marks-ops';

/**
 * 列表挂载的批量查询（N+1 修复）：
 * 每页可达 200 条，逐条 linksFor + marksFor 会产生 401 次 SQL 往返；
 * 批量实现必须**结果与逐条一致**，且查询次数与页大小无关。
 */
const T0 = '2026-11-16T00:00:00.000Z';

function seed(count: number) {
  const db = openDatabase(':memory:');
  migrate(db);
  const mediaRepo = new SqliteMediaRepository(db);
  const marksRepo = new SqliteMarkRepository(db);
  const svc = new MediaApplicationService(mediaRepo, marksRepo);
  const markSvc = new MarksApplicationService(marksRepo, mediaRepo);
  const markA = markSvc.createMark({ name: '甲' }).id;
  const markB = markSvc.createMark({ name: '乙' }).id;

  for (let index = 0; index < count; index += 1) {
    const id = `m-${String(index).padStart(3, '0')}`;
    mediaRepo.upsert(
      {
        id,
        kind: 'movie',
        title: `影片 ${index}`,
        status: 0,
        rating: index % 10,
        genres: [],
        locked: false,
        updatedAt: T0,
      },
      0,
    );
    mediaRepo.link({ mediaId: id, platform: 'tmdb', providerId: `tt-${index}`, updatedAt: T0 });
    const ids = index % 2 === 0 ? [markA] : [markB];
    if (index % 5 === 0) ids.push(index % 2 === 0 ? markB : markA);
    markSvc.setMediaMarks(id, ids, T0);
  }
  return { db, mediaRepo, marksRepo, svc };
}

/** 统计 prepare 次数：批量实现下不应随页大小线性增长。 */
function countStatements(db: SqliteDatabase): { count: number } {
  const counter = { count: 0 };
  const original = db.prepare.bind(db);
  (db as unknown as { prepare: typeof db.prepare }).prepare = ((sql: string) => {
    counter.count += 1;
    return original(sql);
  }) as typeof db.prepare;
  return counter;
}

test.describe('列表 N+1 修复（批量 links/marks）', () => {
  test('批量结果与逐条查询完全一致（含多标注条目）', () => {
    const { db, mediaRepo, marksRepo, svc } = seed(12);
    try {
      const page = svc.listMediaWithLinks({ limit: 50, offset: 0 });
      expect(page.entries.length).toBe(12);
      for (const entry of page.entries) {
        expect(entry.links).toEqual(mediaRepo.linksFor(entry.media.id));
        expect(entry.marks).toEqual(marksRepo.marksFor(entry.media.id));
      }
      // 每 5 条有双标注：确认批量查询没丢多标注
      expect(page.entries.filter((entry) => entry.marks.length === 2).length).toBeGreaterThan(0);
    } finally {
      db.close();
    }
  });

  test('SQL 次数与页大小无关：200 条页不超过固定常数', () => {
    const { db, svc } = seed(200);
    try {
      const counter = countStatements(db);
      const page = svc.listMediaWithLinks({ limit: 200, offset: 0 });
      expect(page.entries.length).toBe(200);
      // 1 次主体 + 1 次 links + 1 次 marks + COUNT；逐条实现会是 400+
      expect(counter.count, `实际 ${counter.count} 次`).toBeLessThanOrEqual(10);
    } finally {
      db.close();
    }
  });

  test('空页与非连续 id 不产生越界或错配', () => {
    const { db, svc } = seed(6);
    try {
      const empty = svc.listMediaWithLinks({ limit: 10, offset: 100 });
      expect(empty.entries).toEqual([]);
      expect(empty.total).toBe(6);

      const page = svc.listMediaWithLinks({ limit: 3, offset: 3 });
      expect(page.entries).toHaveLength(3);
      for (const entry of page.entries) {
        expect(entry.links).toHaveLength(1);
        expect(entry.marks.length).toBeGreaterThanOrEqual(1);
      }
    } finally {
      db.close();
    }
  });
});
