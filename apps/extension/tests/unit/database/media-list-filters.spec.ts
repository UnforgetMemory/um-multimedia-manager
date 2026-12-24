import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';

/**
 * 列表筛选下沉到 SQL（§88 的根因修复）：
 * 标注 / 题材 / 评分门槛不再由客户端对「已加载页」过滤，否则库超过单页时会
 * 漏掉未加载的命中项并谎报「没有匹配」。
 */
function seed() {
  const db = openDatabase(':memory:');
  migrate(db);
  const repo = new SqliteMediaRepository(db);
  const at = '2026-11-16T00:00:00.000Z';
  const insert = (id: string, extra: Record<string, unknown>) =>
    repo.upsert(
      {
        id,
        kind: 'movie',
        status: 0,
        rating: 0,
        genres: [],
        locked: false,
        updatedAt: at,
        ...extra,
      } as never,
      0,
    );
  insert('m-scifi-9', { title: '星际穿越', genres: ['科幻', '冒险'], rating: 9 });
  insert('m-drama-7', { title: '教父', genres: ['剧情', '犯罪'], rating: 7 });
  insert('m-none-0', { title: '无标签', genres: [], rating: 0 });
  db.prepare('INSERT INTO mark_links (mediaId, markId, createdAt) VALUES (?, ?, ?), (?, ?, ?)').run(
    'm-scifi-9',
    'mark-a',
    at,
    'm-drama-7',
    'mark-b',
    at,
  );
  db.prepare(
    'INSERT INTO media_provider_link (mediaId, platform, providerId, updatedAt) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
  ).run('m-scifi-9', 'tmdb', 'tmdb-1', at, 'm-drama-7', 'douban', 'douban-1', at);
  return { db, repo };
}

const baseQuery = { limit: 10, offset: 0 } as const;

test.describe('媒体列表服务端筛选（GET /api/media 的持久化原语）', () => {
  test('题材 OR 语义：命中任一题材即保留', () => {
    const { db, repo } = seed();
    try {
      const one = repo.listMedia({ ...baseQuery, genres: ['科幻'] });
      expect(one.entries.map((row) => row.id)).toEqual(['m-scifi-9']);
      expect(one.total).toBe(1);

      const both = repo.listMedia({ ...baseQuery, genres: ['科幻', '犯罪'] });
      expect(both.entries.map((row) => row.id).sort()).toEqual(['m-drama-7', 'm-scifi-9']);
      expect(both.total).toBe(2);

      const none = repo.listMedia({ ...baseQuery, genres: ['不存在的题材'] });
      expect(none.entries).toEqual([]);
      expect(none.total).toBe(0);

      expect(
        repo.listMedia({ ...baseQuery, platform: 'tmdb' }).entries.map((row) => row.id),
      ).toEqual(['m-scifi-9']);
      expect(repo.listMedia({ ...baseQuery, platform: 'not-linked' }).total).toBe(0);
    } finally {
      db.close();
    }
  });

  test('标注 OR 语义 + 与题材/评分叠加（AND）', () => {
    const { db, repo } = seed();
    try {
      expect(
        repo.listMedia({ ...baseQuery, markIds: ['mark-a'] }).entries.map((row) => row.id),
      ).toEqual(['m-scifi-9']);
      // OR：两个标注都命中各自的条目
      expect(
        repo
          .listMedia({ ...baseQuery, markIds: ['mark-a', 'mark-b'] })
          .entries.map((row) => row.id)
          .sort(),
      ).toEqual(['m-drama-7', 'm-scifi-9']);
      // AND 叠加：标注 mark-a + 题材 剧情 → 无交集
      expect(repo.listMedia({ ...baseQuery, markIds: ['mark-a'], genres: ['剧情'] }).total).toBe(0);
      // 标注 mark-b + 评分 ≥7 → 教父
      expect(
        repo
          .listMedia({ ...baseQuery, markIds: ['mark-b'], minRating: 7 })
          .entries.map((row) => row.id),
      ).toEqual(['m-drama-7']);
    } finally {
      db.close();
    }
  });

  test('评分门槛：minRating 0 视为不过滤；分页 total 反映过滤后总数', () => {
    const { db, repo } = seed();
    try {
      expect(repo.listMedia({ ...baseQuery, minRating: 0 }).total).toBe(3);
      expect(repo.listMedia({ ...baseQuery, minRating: 8 }).total).toBe(1);
      expect(
        repo
          .listMedia({ ...baseQuery, minRating: 7 })
          .entries.map((row) => row.id)
          .sort(),
      ).toEqual(['m-drama-7', 'm-scifi-9']);

      // 分页：过滤后 total=2，limit=1 时仍报 2（客户端据此判断还能加载）
      const page = repo.listMedia({ ...baseQuery, limit: 1, offset: 0, minRating: 7 });
      expect(page.entries).toHaveLength(1);
      expect(page.total).toBe(2);
    } finally {
      db.close();
    }
  });

  test('kind/status/q 与新增筛选共存', () => {
    const { db, repo } = seed();
    try {
      expect(repo.listMedia({ ...baseQuery, q: '星际', genres: ['科幻'] }).total).toBe(1);
      expect(repo.listMedia({ ...baseQuery, q: '星际', genres: ['剧情'] }).total).toBe(0);
      expect(repo.listMedia({ ...baseQuery, status: 0, minRating: 9 }).total).toBe(1);
      expect(repo.listMedia({ ...baseQuery, kind: 'tv', genres: ['科幻'] }).total).toBe(0);
    } finally {
      db.close();
    }
  });
});
