import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';
import { MediaApplicationService } from '@umm/application/media-ops';
import { MarksApplicationService } from '@umm/application/marks-ops';

/**
 * 媒体库规模基准（20,000 条）：列表查询 + 筛选 + 分页的耗时预算。
 *
 * 背景：列表每页 200 条，且每次请求还要算 COUNT 与全库 stats（SUM/AVG）。
 * 题材筛选走 `json_each` 全展开、标注筛选走 `EXISTS mark_links`——都没有索引。
 * 单用户本地库通常远小于此，但「导入一个大库后界面卡住」是这类实现的典型翻车点，
 * 因此把规模写进守卫：超预算即说明需要加索引或改查询形状。
 */
const T0 = '2026-11-16T00:00:00.000Z';
const ROWS = 20_000;
const GENRES = ['动作', '喜剧', '剧情', '科幻', '动画', '纪录片'];

function seed() {
  const db = openDatabase(':memory:');
  migrate(db);
  const mediaRepo = new SqliteMediaRepository(db);
  const marksRepo = new SqliteMarkRepository(db);
  const markSvc = new MarksApplicationService(marksRepo, mediaRepo);
  const app = new MediaApplicationService(mediaRepo, marksRepo);
  const markIds = ['甲', '乙', '丙', '丁'].map((name) => markSvc.createMark({ name }).id);

  const insertMedia = db.prepare(
    `INSERT INTO media (id, kind, title, genres, status, rating, locked, updatedAt, recordVersion)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1)`,
  );
  const linkMark = db.prepare(
    'INSERT INTO mark_links (mediaId, markId, createdAt) VALUES (?, ?, ?)',
  );
  db.transaction(() => {
    for (let index = 0; index < ROWS; index += 1) {
      const id = `m-${String(index).padStart(5, '0')}`;
      const genres = [GENRES[index % GENRES.length], GENRES[(index + 2) % GENRES.length]];
      insertMedia.run(
        id,
        index % 5 === 0 ? 'tv' : 'movie',
        `影片 ${index}`,
        JSON.stringify(genres),
        index % 4,
        index % 11,
        // updatedAt 递减：让默认排序有稳定且不同的键
        new Date(Date.parse(T0) - index * 60_000).toISOString(),
      );
      if (index % 7 === 0) linkMark.run(id, markIds[index % markIds.length], T0);
    }
  })();
  return { db, repo: mediaRepo, app, markIds };
}

const BUDGET_MS = {
  /** 首页（无筛选）。 */
  plain: 1200,
  /** 题材筛选（json_each 全展开）。 */
  genre: 1500,
  /** 标注筛选（EXISTS mark_links）。 */
  mark: 1500,
  /** 深分页（offset 10000）。 */
  deep: 1500,
};

test('20k 媒体规模：列表查询/筛选/深分页在预算内', () => {
  const { db, repo, app, markIds } = seed();
  try {
    const measure = (label: string, run: () => unknown): number => {
      const startedAt = performance.now();
      run();
      const elapsed = performance.now() - startedAt;
      console.log(`[media-scale] ${label}: ${elapsed.toFixed(1)}ms`);
      return elapsed;
    };

    const plain = measure('plain page 200', () => repo.listMedia({ limit: 200, offset: 0 }));
    const genre = measure('genre filter', () =>
      repo.listMedia({ limit: 200, offset: 0, genres: ['科幻'] }),
    );
    const mark = measure('mark filter', () =>
      repo.listMedia({ limit: 200, offset: 0, markIds: [markIds[0]!] }),
    );
    const deep = measure('deep offset 10000', () => repo.listMedia({ limit: 200, offset: 10_000 }));
    // hero 统计（每次列表请求都会跑：按 kind 的 COUNT/SUM/AVG 全表聚合）
    const stats = measure('hero stats (kind=tv)', () =>
      db
        .prepare(
          `SELECT COUNT(*) AS total,
                  COALESCE(SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END), 0) AS watched,
                  AVG(CASE WHEN rating > 0 THEN rating END) AS average
             FROM media WHERE kind = ?`,
        )
        .get('tv'),
    );
    expect(stats, 'hero 统计预算').toBeLessThan(BUDGET_MS.plain);

    // 应用层完整路径（含批量 links/marks 与 stats 之外的装配）
    const withLinks = measure('application listMediaWithLinks (200)', () =>
      app.listMediaWithLinks({ limit: 200, offset: 0 }),
    );

    expect(plain, 'plain 预算').toBeLessThan(BUDGET_MS.plain);
    expect(genre, 'genre 预算').toBeLessThan(BUDGET_MS.genre);
    expect(mark, 'mark 预算').toBeLessThan(BUDGET_MS.mark);
    expect(deep, 'deep 预算').toBeLessThan(BUDGET_MS.deep);
    expect(withLinks, '应用层预算').toBeLessThan(BUDGET_MS.plain * 2);

    // 结果正确性（不只是快）
    expect(repo.listMedia({ limit: 200, offset: 0 }).total).toBe(ROWS);
    const scifi = repo.listMedia({ limit: 200, offset: 0, genres: ['科幻'] });
    expect(scifi.total).toBeGreaterThan(0);
    expect(scifi.total).toBeLessThan(ROWS);
    expect(scifi.entries.every((row) => (row.genres ?? []).includes('科幻'))).toBe(true);
  } finally {
    db.close();
  }
});
