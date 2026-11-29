import { test, expect } from '@playwright/test';
import {
  MEDIA_KINDS,
  mediaSeasonSchema,
  mediaSeasonsSchema,
  MEDIA_SEASONS_MAX_BYTES,
  listMediaQuerySchema,
  mediaCreateRequestSchema,
  mediaFieldsSchema,
  mediaIngestRequestSchema,
  mediaKindSchema,
  mediaUpdateRequestSchema,
} from '@umm/contracts/api-media';

test.describe('Media API 契约（@umm/contracts/api-media · ADR-031；形状闸与双锁线形）', () => {
  test('kind 枚举：六类媒体类型（含商品）；adult 不是 kind（成熟度属性，不在此轴）', () => {
    expect(MEDIA_KINDS).toEqual(['movie', 'tv', 'music', 'book', 'game', 'product']);
    expect(mediaKindSchema.safeParse('movie').success).toBe(true);
    expect(mediaKindSchema.safeParse('product').success).toBe(true);
    expect(mediaKindSchema.safeParse('adult').success).toBe(false);
    expect(mediaKindSchema.safeParse('Movie').success).toBe(false);
  });

  test('图片地址闸：仅 http(s)/data:image（防 javascript: 与相对路径进 <img>）', () => {
    const ok = ['https://example.test/p.jpg', 'http://a.test/p.jpg', 'data:image/png;base64,AAA'];
    for (const url of ok) {
      expect(mediaFieldsSchema.safeParse({ posterUrl: url }).success, url).toBe(true);
    }
    const bad = ['javascript:alert(1)', '/relative/p.jpg', 'ftp://a.test/p.jpg', ''];
    for (const url of bad) {
      expect(mediaFieldsSchema.safeParse({ posterUrl: url }).success, url).toBe(false);
    }
  });

  test('字段边界：title 512 / year 1800-2200 整数 / genres ≤20×64 / runtime 0-10000', () => {
    expect(mediaFieldsSchema.safeParse({ title: 'x'.repeat(512) }).success).toBe(true);
    expect(mediaFieldsSchema.safeParse({ title: 'x'.repeat(513) }).success).toBe(false);
    expect(mediaFieldsSchema.safeParse({ year: 1799 }).success).toBe(false);
    expect(mediaFieldsSchema.safeParse({ year: 2201 }).success).toBe(false);
    expect(mediaFieldsSchema.safeParse({ year: 1994.5 }).success).toBe(false);
    expect(
      mediaFieldsSchema.safeParse({ genres: Array.from({ length: 20 }, () => '剧情') }).success,
    ).toBe(true);
    expect(
      mediaFieldsSchema.safeParse({ genres: Array.from({ length: 21 }, () => '剧情') }).success,
    ).toBe(false);
    expect(mediaFieldsSchema.safeParse({ runtime: 10001 }).success).toBe(false);
    expect(mediaFieldsSchema.safeParse({ runtime: -1 }).success).toBe(false);
  });

  test('create：kind 必填；status/rating 与记录线同口径（0-3 / 0-10）；links ≤16', () => {
    expect(mediaCreateRequestSchema.safeParse({ title: '无 kind' }).success).toBe(false);
    const base = { kind: 'movie' as const };
    expect(mediaCreateRequestSchema.safeParse({ ...base, status: 3, rating: 10 }).success).toBe(
      true,
    );
    expect(mediaCreateRequestSchema.safeParse({ ...base, status: 4 }).success).toBe(false);
    expect(mediaCreateRequestSchema.safeParse({ ...base, rating: 11 }).success).toBe(false);
    const links = Array.from({ length: 16 }, (_, i) => ({
      platform: 'douban',
      providerId: `p${i}`,
    }));
    expect(mediaCreateRequestSchema.safeParse({ ...base, links }).success).toBe(true);
    expect(
      mediaCreateRequestSchema.safeParse({
        ...base,
        links: [...links, { platform: 'imdb', providerId: 'x' }],
      }).success,
    ).toBe(false);
  });

  test('update：expectedVersion 必填（CAS）；可清空字段 null = 设空、缺席 = 不改动', () => {
    expect(mediaUpdateRequestSchema.safeParse({ title: '缺版本' }).success).toBe(false);
    expect(mediaUpdateRequestSchema.safeParse({ expectedVersion: 0 }).success).toBe(true);
    expect(mediaUpdateRequestSchema.safeParse({ expectedVersion: -1 }).success).toBe(false);
    expect(mediaUpdateRequestSchema.safeParse({ expectedVersion: 1.5 }).success).toBe(false);
    // null = 显式清空（区别于缺席）。
    const cleared = mediaUpdateRequestSchema.parse({
      expectedVersion: 1,
      title: null,
      genres: null,
    });
    expect(cleared.title).toBeNull();
    expect(cleared.genres).toBeNull();
    const untouched = mediaUpdateRequestSchema.parse({ expectedVersion: 1, status: 2 });
    expect(untouched.title).toBeUndefined();
    expect(untouched.genres).toBeUndefined();
    // 行级锁可经 PATCH 置位/撤销（D7）。
    expect(mediaUpdateRequestSchema.parse({ expectedVersion: 1, locked: true }).locked).toBe(true);
  });

  test('list 查询：query string coerce + 默认值 + 边界', () => {
    const parsed = listMediaQuerySchema.parse({});
    expect(parsed).toEqual({ sort: 'updated', limit: 100, offset: 0 });
    const coerced = listMediaQuerySchema.parse({
      status: '2',
      limit: '20',
      offset: '40',
      q: '肖申克',
    });
    expect(coerced.status).toBe(2);
    expect(coerced.limit).toBe(20);
    expect(coerced.offset).toBe(40);
    expect(listMediaQuerySchema.safeParse({ status: 'x' }).success).toBe(false);
    expect(listMediaQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
    expect(listMediaQuerySchema.safeParse({ sort: 'bogus' }).success).toBe(false);
  });

  test('ingest：entries 1-5000 批界；entry = link + fields + 采集时间戳', () => {
    const entry = {
      link: { platform: 'douban', providerId: '1292052' },
      fields: { title: '肖申克的救赎', kind: 'movie' as const },
      updatedAt: '2026-10-16T00:00:00.000Z',
    };
    expect(mediaIngestRequestSchema.safeParse({ origin: 'douban', entries: [] }).success).toBe(
      false,
    );
    expect(mediaIngestRequestSchema.safeParse({ origin: 'douban', entries: [entry] }).success).toBe(
      true,
    );
    expect(mediaIngestRequestSchema.safeParse({ origin: '', entries: [entry] }).success).toBe(
      false,
    );
    expect(
      mediaIngestRequestSchema.safeParse({
        origin: 'douban',
        entries: [{ ...entry, updatedAt: '' }],
      }).success,
    ).toBe(false);
  });

  test('剧集季结构：number=0 特别篇；集数整数；拒绝负集', () => {
    expect(mediaSeasonSchema.safeParse({ number: 1, episodeCount: 10 }).success).toBe(true);
    expect(
      mediaSeasonSchema.safeParse({ number: 0, title: '特别篇', episodeCount: 2 }).success,
    ).toBe(true);
    expect(mediaSeasonSchema.safeParse({ number: 1, episodeCount: -1 }).success).toBe(false);
    expect(mediaSeasonSchema.safeParse({ number: -1, episodeCount: 1 }).success).toBe(false);
    expect(mediaFieldsSchema.safeParse({ seasons: [{ number: 1, episodeCount: 3 }] }).success).toBe(
      true,
    );
  });

  test('季/集不变量：季号、集号唯一；episodeCount 必须覆盖明细', () => {
    expect(
      mediaSeasonsSchema.safeParse([
        { number: 1, episodeCount: 2, episodes: [{ number: 1 }, { number: 2 }] },
        { number: 0, title: '特别篇', episodeCount: 1 },
      ]).success,
    ).toBe(true);
    expect(
      mediaSeasonsSchema.safeParse([
        { number: 1, episodeCount: 2 },
        { number: 1, episodeCount: 3 },
      ]).success,
      '重复季号',
    ).toBe(false);
    expect(
      mediaSeasonsSchema.safeParse([
        { number: 1, episodeCount: 2, episodes: [{ number: 1 }, { number: 1 }] },
      ]).success,
      '重复集号',
    ).toBe(false);
    expect(
      mediaSeasonsSchema.safeParse([
        { number: 1, episodeCount: 1, episodes: [{ number: 1 }, { number: 2 }] },
      ]).success,
      '集数少于明细',
    ).toBe(false);
    // update 请求同样受约束
    expect(
      mediaUpdateRequestSchema.safeParse({
        expectedVersion: 1,
        seasons: [
          { number: 1, episodeCount: 1 },
          { number: 1, episodeCount: 1 },
        ],
      }).success,
    ).toBe(false);
  });

  test('总集数上限：20000 集允许，超过拒绝', () => {
    const seasonsAt = (episodesPerSeason: number) =>
      Array.from({ length: 100 }, (_, index) => ({
        number: index + 1,
        episodeCount: episodesPerSeason,
      }));
    expect(mediaSeasonsSchema.safeParse(seasonsAt(200)).success).toBe(true);
    expect(mediaSeasonsSchema.safeParse(seasonsAt(201)).success).toBe(false);
  });

  test('序列化字节预算：契约合法的形状必须能被写接口收下（≤ 3MB）', () => {
    const posterUrl = (ch: string) => `https://image.example/${ch.repeat(400)}`;
    const extreme = Array.from({ length: 100 }, (_, seasonIndex) => ({
      number: seasonIndex + 1,
      episodeCount: 200,
      episodes: Array.from({ length: 200 }, (_, episodeIndex) => ({
        number: episodeIndex + 1,
        title: `第 ${episodeIndex + 1} 集：一个真实长度的分集标题`,
        status: 2,
        posterUrl: posterUrl('a'),
      })),
    }));
    // 20k 集 × 长海报 URL ≈ 46MB —— 形状合法但不可能写进 4MB body，必须被契约拒绝
    expect(
      mediaSeasonsSchema.safeParse(extreme).success,
      '超 body 预算的合法形状必须被拒（否则线上必 413）',
    ).toBe(false);

    // 契约上限内的正常数据（20k 集、短标题、无海报）必须通过
    const normal = Array.from({ length: 100 }, (_, seasonIndex) => ({
      number: seasonIndex + 1,
      episodeCount: 200,
      episodes: Array.from({ length: 200 }, (_, episodeIndex) => ({
        number: episodeIndex + 1,
        title: `E${episodeIndex + 1}`,
        status: 0,
      })),
    }));
    expect(mediaSeasonsSchema.safeParse(normal).success).toBe(true);
    expect(MEDIA_SEASONS_MAX_BYTES).toBeLessThan(4 * 1024 * 1024);
  });
});
