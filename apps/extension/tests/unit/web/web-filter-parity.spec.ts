import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';
import { MediaApplicationService } from '@umm/application/media-ops';
import { MarksApplicationService } from '@umm/application/marks-ops';
import { matchesMediaFilters } from '@umm/web/movies/media-filter-match';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';
import type { MediaEntryResponse } from '@umm/contracts/api-media';

/**
 * 筛选语义**漂移守卫**（§100 自省的落地）。
 *
 * `matchesMediaFilters`（客户端，用于「编辑后条目是否该留在墙上」）是服务端 SQL
 * 条件的**手写副本**。两边一旦不同步，客户端就会误删/误留条目——而且不会有任何
 * 编译期提示。这里用同一份数据分别跑 SQL 与客户端判定，断言结果集完全一致。
 */
const T0 = '2026-11-16T00:00:00.000Z';

interface SeedRow {
  id: string;
  kind?: string;
  status?: number;
  title?: string | null;
  originalTitle?: string | null;
  genres?: string[];
  rating?: number;
  marks?: string[];
}

function seed(rows: SeedRow[]) {
  const db = openDatabase(':memory:');
  migrate(db);
  const mediaRepo = new SqliteMediaRepository(db);
  const marksRepo = new SqliteMarkRepository(db);
  const markSvc = new MarksApplicationService(marksRepo, mediaRepo);
  const app = new MediaApplicationService(mediaRepo, marksRepo);

  const markIdByName = new Map<string, string>();
  for (const name of ['甲', '乙']) {
    markIdByName.set(name, markSvc.createMark({ name }).id);
  }
  for (const row of rows) {
    mediaRepo.upsert(
      {
        id: row.id,
        kind: (row.kind ?? 'movie') as 'movie' | 'tv' | 'music' | 'book' | 'game' | 'product',
        ...(row.title === undefined || row.title === null ? {} : { title: row.title }),
        ...(row.originalTitle === undefined || row.originalTitle === null
          ? {}
          : { originalTitle: row.originalTitle }),
        status: row.status ?? 0,
        rating: row.rating ?? 0,
        genres: row.genres ?? [],
        locked: false,
        updatedAt: T0,
      },
      0,
    );
    const markIds = (row.marks ?? []).map((name) => markIdByName.get(name)!);
    if (markIds.length > 0) markSvc.setMediaMarks(row.id, markIds, T0);
  }
  return { db, repo: mediaRepo, app, markIdByName };
}

function filters(over: Partial<MediaFilters> = {}): MediaFilters {
  return {
    q: '',
    status: '',
    kind: 'movie',
    sort: 'updated',
    markIds: new Set<string>(),
    genres: new Set<string>(),
    minRating: '',
    platform: '',
    year: '',
    decade: '',
    ...over,
  };
}

/** 把 MediaFilters 翻成仓储查询参数（与 MoviesView/use-media-server-filters 同口径）。 */
function toQuery(f: MediaFilters) {
  return {
    kind: f.kind,
    ...(f.status !== '' ? { status: Number(f.status) } : {}),
    ...(f.q !== '' ? { q: f.q } : {}),
    ...(f.markIds.size > 0 ? { markIds: [...f.markIds] } : {}),
    ...(f.genres.size > 0 ? { genres: [...f.genres] } : {}),
    ...(f.minRating !== '' ? { minRating: Number(f.minRating) } : {}),
    limit: 500,
    offset: 0,
  };
}

const ROWS: SeedRow[] = [
  { id: 'm1', title: 'Interstellar', genres: ['科幻'], rating: 9, marks: ['甲'] },
  { id: 'm2', title: 'The Godfather', genres: ['剧情'], rating: 7, marks: ['乙'] },
  {
    id: 'm3',
    title: '教父',
    originalTitle: 'The Godfather',
    genres: ['剧情', '犯罪'],
    rating: 8,
  },
  { id: 'm4', title: 'Space Odyssey', genres: ['科幻', '冒险'], rating: 6, marks: ['甲', '乙'] },
  { id: 'm5', title: '无标签', status: 2 },
  { id: 'm6', kind: 'tv', title: 'Black Mirror', genres: ['科幻'], rating: 9 },
  { id: 'm7', title: 'interstellar II', status: 1, genres: ['科幻'], rating: 5 },
];

test.describe('筛选语义漂移守卫：SQL 与客户端判定必须一致', () => {
  const cases: Array<{ name: string; make: (ids: Map<string, string>) => MediaFilters }> = [
    { name: '无筛选', make: () => filters() },
    { name: '类型', make: () => filters({ kind: 'tv' }) },
    { name: '状态', make: () => filters({ status: '2' }) },
    { name: '标题子串（大写 URL 语义不变）', make: () => filters({ q: 'godfather' }) },
    { name: '标题子串（匹配 originalTitle）', make: () => filters({ q: 'God' }) },
    { name: '标注 OR（单个）', make: (ids) => filters({ markIds: new Set([ids.get('甲')!]) }) },
    {
      name: '标注 OR（两个）',
      make: (ids) => filters({ markIds: new Set([ids.get('甲')!, ids.get('乙')!]) }),
    },
    { name: '题材 OR', make: () => filters({ genres: new Set(['科幻']) }) },
    { name: '题材 OR（多值）', make: () => filters({ genres: new Set(['剧情', '犯罪']) }) },
    { name: '评分下限', make: () => filters({ minRating: '8' }) },
    {
      name: '组合：题材 + 评分 + 标注',
      make: (ids) =>
        filters({
          genres: new Set(['科幻']),
          minRating: '8',
          year: '',
          decade: '',
          markIds: new Set([ids.get('甲')!]),
        }),
    },
    {
      name: '组合：类型 + 标题 + 题材',
      make: () => filters({ kind: 'movie', q: 'space', genres: new Set(['冒险']) }),
    },
    { name: '无交集', make: () => filters({ genres: new Set(['不存在']), minRating: '9' }) },
  ];

  for (const testCase of cases) {
    test(`一致性：${testCase.name}`, () => {
      const { db, repo, app, markIdByName } = seed(ROWS);
      try {
        const f = testCase.make(markIdByName);
        // 服务端 SQL 结果
        const sqlIds = repo
          .listMedia(toQuery(f))
          .entries.map((entry) => entry.id)
          .sort();
        // 客户端判定结果（先取全部条目，再用同一谓词过滤）
        const all = app.listMediaWithLinks({ limit: 500, offset: 0 }).entries;
        const clientIds = all
          .filter((entry) => matchesMediaFilters(entry as MediaEntryResponse, f))
          .map((entry) => entry.media.id)
          .sort();
        expect(clientIds, `SQL 与客户端判定必须一致（${testCase.name}）`).toEqual(sqlIds);
      } finally {
        db.close();
      }
    });
  }

  test('边界：LIKE 元字符在客户端按字面处理（服务端转义后同样按字面）', () => {
    const { db, repo, app } = seed([
      { id: 'p1', title: '100% Real' },
      { id: 'p2', title: '100 Real' },
    ]);
    try {
      const f = filters({ q: '100%' });
      const sqlIds = repo.listMedia(toQuery(f)).entries.map((e) => e.id);
      const clientIds = app
        .listMediaWithLinks({ limit: 500, offset: 0 })
        .entries.filter((e) => matchesMediaFilters(e as MediaEntryResponse, f))
        .map((e) => e.media.id);
      expect(sqlIds).toEqual(['p1']);
      expect(clientIds, '% 不得被当通配符').toEqual(['p1']);
    } finally {
      db.close();
    }
  });

  test('边界：大小写敏感性一致（ASCII）', () => {
    const { db, repo, app } = seed([
      { id: 'c1', title: 'Interstellar' },
      { id: 'c2', title: 'interstellar' },
    ]);
    try {
      for (const q of ['inter', 'INTER', 'InterStellar']) {
        const f = filters({ q });
        const sqlIds = repo
          .listMedia(toQuery(f))
          .entries.map((e) => e.id)
          .sort();
        const clientIds = app
          .listMediaWithLinks({ limit: 500, offset: 0 })
          .entries.filter((e) => matchesMediaFilters(e as MediaEntryResponse, f))
          .map((e) => e.media.id)
          .sort();
        expect(clientIds, `q=${q}`).toEqual(sqlIds);
        expect(sqlIds, `q=${q} 两边都应命中两条`).toHaveLength(2);
      }
    } finally {
      db.close();
    }
  });
});
