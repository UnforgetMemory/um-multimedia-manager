import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  warehouseEventsResponseSchema,
  warehouseOverviewResponseSchema,
  warehouseSearchResponseSchema,
} from '@umm/contracts/api-warehouse';
import { createApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { getOverview, search } from '@umm/server/warehouse/analytics';
import {
  postIngest,
  postMark,
  postMedia,
  putMediaMarks,
  shutdown,
  start,
} from '../../helpers/server-api-fixtures';
import { EventLog } from '@umm/server/flow/events';

/**
 * 数据仓库分析/搜索面（ADR-118 本期新业务）的端到端契约。
 *
 * 覆盖：全库概览聚合口径（status=2 才算已看 / byStatus 固定四档 / 平台分布）、
 * 跨实体检索（media + 派生记录表、LIKE 元字符字面化、字段语义 url vs posterUrl）、
 * 服务流事件（写入即扇出、新→旧、limit 边界）以及响应形状与 zod 契约一致性。
 * 断言只认 server 自己落库后的 HTTP 结果（不采信 UI 文案）。
 */

interface SeedResult {
  mediaA: { id: string };
  mediaB: { id: string };
  markId: string;
}

async function seed(base: string): Promise<SeedResult> {
  const markRes = await postMark(base, { name: '诺兰导演', color: '#6d28d9' });
  expect(markRes.status).toBe(201);
  const mark = (await markRes.json()) as { mark: { id: string } };

  const mediaA = await postMedia(base, {
    kind: 'movie',
    title: '星际穿越',
    originalTitle: 'Interstellar',
    year: 2014,
    posterUrl: 'https://example.test/interstellar.jpg',
    status: 2,
    rating: 8,
    comment: '穿越虫洞',
    genres: ['科幻', '冒险'],
    links: [{ platform: 'tmdb', providerId: '157336', storeKey: 'movie::157336' }],
  });
  expect(mediaA.status).toBe(201);
  const a = (await mediaA.json()) as { media: { id: string } };

  const mediaB = await postMedia(base, {
    kind: 'tv',
    title: '黑镜',
    year: 2019,
    status: 3,
    rating: 0,
    genres: ['剧情'],
    links: [
      { platform: 'tmdb', providerId: '42009', storeKey: 'tv::42009' },
      { platform: 'douban', providerId: '20597908', storeKey: 'tv::20597908' },
    ],
  });
  expect(mediaB.status).toBe(201);
  const b = (await mediaB.json()) as { media: { id: string } };

  // 打标：走 flow 扇出，事件流里会出现 marks.set
  const tag = await putMediaMarks(base, a.media.id, [mark.mark.id]);
  expect(tag.status).toBe(200);

  const ingest = await postIngest(base, {
    store: 'douban_records',
    entries: [
      {
        key: 'movie::1292052',
        record: {
          url: 'https://movie.douban.com/subject/1292052/',
          status: 2,
          rating: 9,
          comment: '希望是件好事',
          updatedAt: '2026-12-03T00:00:00.000Z',
          linkedIds: {},
        },
      },
      {
        key: 'tv::111',
        record: {
          url: 'https://movie.douban.com/subject/111/',
          status: 1,
          rating: 6,
          comment: '黑镜 未来科技',
          updatedAt: '2026-12-02T00:00:00.000Z',
          linkedIds: {},
        },
      },
    ],
  });
  expect(ingest.status).toBe(200);

  const imdb = await postIngest(base, {
    store: 'imdb_records',
    entries: [
      {
        key: 'movie::tt0816692',
        record: {
          url: 'https://www.imdb.com/title/tt0816692/',
          status: 2,
          rating: 8,
          comment: '',
          updatedAt: '2026-12-01T00:00:00.000Z',
          linkedIds: {},
        },
      },
    ],
  });
  expect(imdb.status).toBe(200);

  return { mediaA: a.media, mediaB: b.media, markId: mark.mark.id };
}

async function fetchJson(url: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url);
  return { status: response.status, body: await response.json() };
}

test.describe('@umm/server /api/warehouse（分析搜索面）', () => {
  test('overview：聚合口径 + byStatus 固定四档 + zod 响应契约', async () => {
    const { app, base } = await start();
    try {
      const empty = await fetchJson(`${base}/api/warehouse/overview`);
      expect(empty.status).toBe(200);
      const emptyParsed = warehouseOverviewResponseSchema.safeParse(empty.body);
      expect(emptyParsed.success).toBe(true);
      if (!emptyParsed.success) throw new Error(JSON.stringify(emptyParsed.error.issues));
      expect(emptyParsed.data.overview).toMatchObject({
        totalMedia: 0,
        totalRecords: 0,
        totalLinks: 0,
        totalMarks: 0,
        watched: 0,
        averageRating: null,
        eventCount: 0,
        byKind: [],
        byPlatform: [],
      });
      expect(emptyParsed.data.overview.activity).toHaveLength(7);
      expect(emptyParsed.data.overview.activity.every((day) => day.count === 0)).toBe(true);
      expect(emptyParsed.data.overview.byRating).toHaveLength(11);
      expect(emptyParsed.data.overview.byRating.every((row) => row.count === 0)).toBe(true);
      expect(emptyParsed.data.overview.byYear).toEqual([]);
      expect(emptyParsed.data.overview.topGenres).toEqual([]);
      expect(emptyParsed.data.overview.topRated).toEqual([]);
      expect(emptyParsed.data.overview.byStatus.map((row) => row.key)).toEqual([
        '0',
        '1',
        '2',
        '3',
      ]);
      expect(emptyParsed.data.overview.byStatus.every((row) => row.count === 0)).toBe(true);

      const seeded = await seed(base);
      const overview = await fetchJson(`${base}/api/warehouse/overview`);
      expect(overview.status).toBe(200);
      const parsed = warehouseOverviewResponseSchema.safeParse(overview.body);
      expect(parsed.success).toBe(true);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));

      expect(parsed.data.overview).toMatchObject({
        totalMedia: 2,
        totalRecords: 3,
        totalLinks: 3,
        totalMarks: 1,
        // 只有 media.status=2 计入已看；记录镜像的 status=2 不重复计
        watched: 1,
        // 只有 media 评分参与均分（8；未评分不进分母）
        averageRating: 8,
        // 种子：media.created ×2 + marks.set ×1 + records.upserted ×2
        eventCount: 5,
      });
      expect(parsed.data.overview.activity).toHaveLength(7);
      expect(parsed.data.overview.activity.map((day) => day.date)).toEqual(
        [...parsed.data.overview.activity.map((day) => day.date)].sort(),
      );
      expect(parsed.data.overview.activity.reduce((sum, day) => sum + day.count, 0)).toBe(5);
      expect(parsed.data.overview.byStatus).toEqual([
        { key: '0', count: 0 },
        { key: '1', count: 0 },
        { key: '2', count: 1 },
        { key: '3', count: 1 },
      ]);
      expect(parsed.data.overview.byKind).toEqual([
        { kind: 'movie', count: 1, watched: 1, average: 8 },
        { kind: 'tv', count: 1, watched: 0, average: null },
      ]);
      expect(parsed.data.overview.byPlatform).toEqual([
        { key: 'tmdb', count: 2 },
        { key: 'douban', count: 1 },
      ]);
      expect(parsed.data.overview.byRating.filter((row) => row.count > 0)).toEqual([
        { rating: 0, count: 1 },
        { rating: 8, count: 1 },
      ]);
      expect(parsed.data.overview.byYear).toEqual([
        { year: 2019, count: 1 },
        { year: 2014, count: 1 },
      ]);
      expect(parsed.data.overview.topGenres.map((row) => row.genre).sort()).toEqual(
        ['剧情', '冒险', '科幻'].sort(),
      );
      expect(parsed.data.overview.topGenres.every((row) => row.count === 1)).toBe(true);
      expect(parsed.data.overview.topRated).toEqual([
        {
          id: seeded.mediaA.id,
          title: '星际穿越',
          year: 2014,
          rating: 8,
          posterUrl: 'https://example.test/interstellar.jpg',
        },
      ]);
    } finally {
      shutdown(app);
    }
  });

  test('search：跨 media 与派生表；LIKE 元字符按字面；url 与 posterUrl 不混用', async () => {
    const { app, base } = await start();
    try {
      const seeded = await seed(base);

      const byTitle = await fetchJson(
        `${base}/api/warehouse/search?q=${encodeURIComponent('星际')}`,
      );
      expect(byTitle.status).toBe(200);
      const titleParsed = warehouseSearchResponseSchema.safeParse(byTitle.body);
      expect(titleParsed.success).toBe(true);
      if (!titleParsed.success) throw new Error(JSON.stringify(titleParsed.error.issues));
      expect(titleParsed.data.hits).toHaveLength(1);
      expect(titleParsed.data.hits[0]).toMatchObject({
        source: 'media',
        store: 'media',
        key: seeded.mediaA.id,
        title: '星际穿越',
        subtitle: 'Interstellar',
        kind: 'movie',
        url: null,
        posterUrl: 'https://example.test/interstellar.jpg',
        status: 2,
        rating: 8,
      });

      const byComment = await fetchJson(
        `${base}/api/warehouse/search?q=${encodeURIComponent('希望')}`,
      );
      expect(byComment.status).toBe(200);
      const commentParsed = warehouseSearchResponseSchema.safeParse(byComment.body);
      expect(commentParsed.success).toBe(true);
      if (!commentParsed.success) throw new Error(JSON.stringify(commentParsed.error.issues));
      expect(commentParsed.data.hits).toHaveLength(1);
      expect(commentParsed.data.hits[0]).toMatchObject({
        source: 'record',
        store: 'douban_movie',
        key: 'movie::1292052',
        title: '希望是件好事',
        subtitle: 'movie::1292052',
        kind: 'movie',
        url: 'https://movie.douban.com/subject/1292052/',
        posterUrl: null,
      });

      // 同一关键词命中 media 与 record：来源标记必须区分
      const both = await fetchJson(`${base}/api/warehouse/search?q=${encodeURIComponent('黑镜')}`);
      expect(both.status).toBe(200);
      const bothParsed = warehouseSearchResponseSchema.safeParse(both.body);
      expect(bothParsed.success).toBe(true);
      if (!bothParsed.success) throw new Error(JSON.stringify(bothParsed.error.issues));
      expect(bothParsed.data.hits.map((hit) => hit.source).sort()).toEqual(['media', 'record']);
      expect(bothParsed.data.hits.find((hit) => hit.source === 'media')?.url).toBeNull();
      expect(bothParsed.data.hits.find((hit) => hit.source === 'record')?.url).toContain(
        'douban.com',
      );

      // LIKE 元字符：% 与 _ 都按字面处理（不能把用户输入当通配符）
      const literal = await postMedia(base, { kind: 'movie', title: '100% 纯净' });
      expect(literal.status).toBe(201);
      await postMedia(base, { kind: 'movie', title: '100 纯净' });
      const percent = await fetchJson(
        `${base}/api/warehouse/search?q=${encodeURIComponent('100%')}`,
      );
      expect(percent.status).toBe(200);
      const percentParsed = warehouseSearchResponseSchema.safeParse(percent.body);
      expect(percentParsed.success).toBe(true);
      if (!percentParsed.success) throw new Error(JSON.stringify(percentParsed.error.issues));
      expect(percentParsed.data.hits.map((hit) => hit.title)).toEqual(['100% 纯净']);

      const underscore = await fetchJson(
        `${base}/api/warehouse/search?q=${encodeURIComponent('_)')}`,
      );
      expect(underscore.status).toBe(200);
      const underscoreParsed = warehouseSearchResponseSchema.safeParse(underscore.body);
      expect(underscoreParsed.success).toBe(true);
      if (!underscoreParsed.success) throw new Error(JSON.stringify(underscoreParsed.error.issues));
      expect(underscoreParsed.data.hits).toEqual([]);
    } finally {
      shutdown(app);
    }
  });

  test('search：q/limit 边界 400（空 q、超长、0/101/小数）；limit 截断生效', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      const invalid = [
        '',
        '?q=',
        '?q=%20%20',
        `?q=${'a'.repeat(257)}`,
        '?q=x&limit=0',
        '?q=x&limit=101',
        '?q=x&limit=1.5',
        '?q=x&offset=-1',
        '?q=x&offset=10001',
        '?q=x&source=everything',
      ];
      for (const query of invalid) {
        const response = await fetch(`${base}/api/warehouse/search${query}`);
        expect(response.status, `query=${query}`).toBe(400);
      }
      const limited = await fetchJson(`${base}/api/warehouse/search?q=movie&limit=1`);
      expect(limited.status).toBe(200);
      const parsed = warehouseSearchResponseSchema.safeParse(limited.body);
      expect(parsed.success).toBe(true);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));
      expect(parsed.data.hits).toHaveLength(1);
    } finally {
      shutdown(app);
    }
  });

  test('search：offset/hasMore 分页与 source 过滤', async () => {
    const { app, base } = await start();
    try {
      const entries = Array.from({ length: 5 }, (_, index) => ({
        key: `movie::page${index}`,
        record: {
          url: `https://example.test/page${index}`,
          status: 0,
          rating: 0,
          comment: 'page hit',
          updatedAt: `2026-12-0${index + 1}T00:00:00.000Z`,
          linkedIds: {},
        },
      }));
      expect((await postIngest(base, { store: 'douban_records', entries })).status).toBe(200);

      const page = async (offset: number, source = 'all') => {
        const response = await fetch(
          `${base}/api/warehouse/search?q=page&limit=2&offset=${offset}&source=${source}`,
        );
        expect(response.status).toBe(200);
        const parsed = warehouseSearchResponseSchema.safeParse(await response.json());
        expect(parsed.success).toBe(true);
        if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));
        return parsed.data;
      };

      const first = await page(0);
      expect(first.hits.map((hit) => hit.key)).toEqual(['movie::page4', 'movie::page3']);
      expect(first.hasMore).toBe(true);
      const second = await page(2);
      expect(second.hits.map((hit) => hit.key)).toEqual(['movie::page2', 'movie::page1']);
      expect(second.hasMore).toBe(true);
      const third = await page(4);
      expect(third.hits.map((hit) => hit.key)).toEqual(['movie::page0']);
      expect(third.hasMore).toBe(false);

      const mediaOnly = await page(0, 'media');
      expect(mediaOnly.hits).toEqual([]);
      expect(mediaOnly.hasMore).toBe(false);
      const recordOnly = await page(0, 'record');
      expect(recordOnly.hits.map((hit) => hit.key)).toEqual(['movie::page4', 'movie::page3']);
      expect(recordOnly.hasMore).toBe(true);
    } finally {
      shutdown(app);
    }
  });

  test('events：写入即扇出、新→旧、total 与 limit 边界', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      const response = await fetch(`${base}/api/warehouse/events?limit=5`);
      expect(response.status).toBe(200);
      const body = await response.json();
      const parsed = warehouseEventsResponseSchema.safeParse(body);
      expect(parsed.success).toBe(true);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));

      expect(parsed.data.events.length).toBe(5);
      expect(parsed.data.total).toBe(5);
      expect(parsed.data.total).toBeGreaterThanOrEqual(parsed.data.events.length);
      const types = parsed.data.events.map((event) => event.type);
      // 最近的写入在列表前部；种子最后一步是 imdb 的 records.upserted
      expect(types[0]).toBe('records.upserted');
      expect(types).toEqual(
        expect.arrayContaining(['media.created', 'records.upserted', 'marks.set']),
      );
      // 新→旧：时间单调不增
      const times = parsed.data.events.map((event) => Date.parse(event.at));
      expect(times).toEqual([...times].sort((a, b) => b - a));

      for (const query of ['?limit=0', '?limit=201', '?limit=abc']) {
        expect((await fetch(`${base}/api/warehouse/events${query}`)).status).toBe(400);
      }
    } finally {
      shutdown(app);
    }
  });

  test('activity：UTC 按日聚合、缺日补 0、eventCount 含全量', async () => {
    const { app } = await start();
    try {
      let current = new Date('2026-12-05T12:00:00.000Z');
      const log = new EventLog(app.db, { now: () => current });
      log.emit('day.5', {});
      current = new Date('2026-12-08T12:00:00.000Z');
      log.emit('day.8a', {});
      log.emit('day.8b', {});
      current = new Date('2026-12-11T12:00:00.000Z');
      log.emit('day.11', {});

      const overview = getOverview(app.db, [], new Date('2026-12-11T18:00:00.000Z'));
      expect(overview.eventCount).toBe(4);
      expect(overview.activity).toEqual([
        { date: '2026-12-05', count: 1 },
        { date: '2026-12-06', count: 0 },
        { date: '2026-12-07', count: 0 },
        { date: '2026-12-08', count: 2 },
        { date: '2026-12-09', count: 0 },
        { date: '2026-12-10', count: 0 },
        { date: '2026-12-11', count: 1 },
      ]);
    } finally {
      shutdown(app);
    }
  });

  test('events 持久化：重启后仍可见；启动 prune 清 30 天前', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-events-'));
    const dbPath = path.join(dir, 'events.sqlite');
    const webDir = path.join(dir, 'no-web');
    const first = createApp({ ...DEFAULT_SERVER_CONFIG, port: 0, dbPath, webDir });
    try {
      first.events.emit('test.persisted', { n: 1 });
      const old = new EventLog(first.db, {
        now: () => new Date('2020-01-01T00:00:00.000Z'),
      });
      old.emit('test.expired', {});
      expect(old.list(10).map((event) => event.type)).toContain('test.persisted');
    } finally {
      first.close();
    }

    const second = createApp({ ...DEFAULT_SERVER_CONFIG, port: 0, dbPath, webDir });
    try {
      const types = second.events.list(10).map((event) => event.type);
      expect(types).toContain('test.persisted');
      expect(types).not.toContain('test.expired');
      expect(second.events.size).toBe(1);
    } finally {
      second.close();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  });

  test('EventLog 滚动保留：进程内超过 30 天的旧事件在下一次写入时清理', async () => {
    const { app } = await start();
    try {
      let current = new Date('2026-01-01T00:00:00.000Z');
      const log = new EventLog(app.db, { now: () => current });
      log.emit('old', {});
      current = new Date('2026-02-15T00:00:00.000Z');
      log.emit('new', {});
      expect(log.list().map((event) => event.type)).toEqual(['new']);
    } finally {
      shutdown(app);
    }
  });

  test('纯函数层：getOverview/search 空库形状（路由之外的直接调用同口径）', () => {
    const app = createApp({ ...DEFAULT_SERVER_CONFIG, port: 0, dbPath: ':memory:' });
    try {
      const overview = getOverview(app.db, []);
      expect(overview.totalMedia).toBe(0);
      expect(overview.byStatus).toHaveLength(4);
      expect(search(app.db, [], 'anything', 10)).toEqual({ hits: [], hasMore: false });
    } finally {
      app.close();
    }
  });
});
