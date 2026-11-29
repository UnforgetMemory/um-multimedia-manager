import { test, expect } from '@playwright/test';
import type { MediaSeason } from '@umm/contracts/api-media';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { summarizeSeasons } from '@umm/server/media-summary';

/**
 * 列表响应的季结构瘦身。
 *
 * 问题（实测）：`GET /api/media` 把完整 seasons（含每集标题/海报）一起返回，一部
 * 10 季 × 20 集的剧集单条 **21.8 KB**；墙一页 200 条 ≈ **4.3 MB**。而卡片只需要
 * 进度数字（`PosterCard` 的 tvMeta / hero 进度），分集明细只在详情里用。
 *
 * 方案：列表按摘要返回（去掉 episodes，补 totalEpisodes/watchedEpisodes），
 * 详情仍返回全量。
 */
async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    // 展开默认值再覆盖：ServerConfig 新增字段时不必逐个改这里（少一处脆弱的清单副本）
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-summary-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 10 季 × 20 集，带标题与海报（体积压力形状）。 */
function bigSeasons(): MediaSeason[] {
  return Array.from({ length: 10 }, (_, seasonIndex) => ({
    number: seasonIndex + 1,
    title: `第 ${seasonIndex + 1} 季`,
    episodeCount: 20,
    posterUrl: `https://img.example.com/s${seasonIndex + 1}.jpg`,
    episodes: Array.from({ length: 20 }, (_, episodeIndex) => ({
      number: episodeIndex + 1,
      title: `S${String(seasonIndex + 1).padStart(2, '0')}E${String(episodeIndex + 1).padStart(2, '0')} 分集标题占位`,
      posterUrl: `https://img.example.com/s${seasonIndex + 1}e${episodeIndex + 1}.jpg`,
      status: episodeIndex % 2 === 0 ? 2 : 0,
    })),
  }));
}

test.describe('summarizeSeasons（纯函数）', () => {
  test('去掉 episodes；保留季号/标题/集数/海报/状态；补 total/watched', () => {
    const summary = summarizeSeasons([
      {
        number: 1,
        title: '第一季',
        episodeCount: 10,
        posterUrl: 'https://x/1.jpg',
        status: 1,
        episodes: [
          { number: 1, status: 2 },
          { number: 2, status: 0 },
          { number: 3, status: 2 },
        ],
      },
    ]);
    expect(summary).toHaveLength(1);
    const season = summary[0]!;
    expect(season).not.toHaveProperty('episodes', undefined);
    expect(season.episodes, 'episodes 已剥离').toBeUndefined();
    expect(season).toMatchObject({
      number: 1,
      title: '第一季',
      episodeCount: 10,
      posterUrl: 'https://x/1.jpg',
      status: 1,
      totalEpisodes: 10,
      watchedEpisodes: 2,
    });
  });

  test('已看集数口径与前端 watchedEpisodeCount 一致（季状态为权威）', () => {
    // status=2 看过 → 全部集视为已看，即使逐集明细滞后
    expect(
      summarizeSeasons([
        { number: 1, episodeCount: 12, status: 2, episodes: [{ number: 1, status: 0 }] },
      ])[0]?.watchedEpisodes,
    ).toBe(12);
    // status=0 未看 → 0，即使有逐集标成看过（显式季状态优先）
    expect(
      summarizeSeasons([
        { number: 1, episodeCount: 5, status: 0, episodes: [{ number: 1, status: 2 }] },
      ])[0]?.watchedEpisodes,
    ).toBe(0);
    // status=1 想看 → 数逐集
    expect(
      summarizeSeasons([
        {
          number: 1,
          episodeCount: 5,
          status: 1,
          episodes: [
            { number: 1, status: 2 },
            { number: 2, status: 2 },
            { number: 3, status: 0 },
          ],
        },
      ])[0]?.watchedEpisodes,
    ).toBe(2);
    // 无显式状态 → 数逐集
    expect(
      summarizeSeasons([{ number: 1, episodeCount: 3, episodes: [{ number: 1, status: 2 }] }])[0]
        ?.watchedEpisodes,
    ).toBe(1);
  });

  test('totalEpisodes 取 max(episodeCount, 明细最大集号)（与 episodesOf 同口径）', () => {
    expect(
      summarizeSeasons([
        // 声明 5 集，明细却到第 7 集：以前端 episodesOf 的 max 语义为准
        { number: 1, episodeCount: 5, episodes: [{ number: 7, status: 0 }] },
      ])[0]?.totalEpisodes,
    ).toBe(7);
    // 无明细
    expect(summarizeSeasons([{ number: 1, episodeCount: 8 }])[0]).toMatchObject({
      totalEpisodes: 8,
      watchedEpisodes: 0,
    });
  });

  test('特别篇（number=0）同样处理；空数组原样', () => {
    const summary = summarizeSeasons([{ number: 0, title: '特别篇', episodeCount: 2, status: 2 }]);
    expect(summary[0]).toMatchObject({ number: 0, totalEpisodes: 2, watchedEpisodes: 2 });
    expect(summarizeSeasons([])).toEqual([]);
  });
});

test.describe('列表/详情的 seasons 形状差异', () => {
  test('列表瘦身、详情全量；两者进度数字一致', async () => {
    const { app, base } = await start();
    try {
      const created = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'tv', title: '体积测试剧', seasons: bigSeasons() }),
      });
      expect(created.status).toBe(201);
      const id = ((await created.json()) as { media: { id: string } }).media.id;

      // 列表：无 episodes，有摘要数字
      const listBody = await (await fetch(`${base}/api/media?limit=1`)).text();
      const list = JSON.parse(listBody) as {
        entries: Array<{
          media: { seasons: Array<Record<string, unknown>> };
        }>;
      };
      const listSeasons = list.entries[0]!.media.seasons;
      expect(listSeasons).toHaveLength(10);
      // 显式形状标记：消费方据此决定是否拉详情（不再靠猜形状）
      expect(
        (list.entries[0]!.media as { seasonsOmitted?: boolean }).seasonsOmitted,
        '列表标记 seasonsOmitted',
      ).toBe(true);
      for (const season of listSeasons) {
        expect(season.episodes, '列表不带 episodes').toBeUndefined();
        expect(typeof season.totalEpisodes).toBe('number');
        expect(typeof season.watchedEpisodes).toBe('number');
      }

      // 详情：全量 episodes
      const detailBody = await (await fetch(`${base}/api/media/${id}`)).text();
      const detail = JSON.parse(detailBody) as {
        media: { seasons: Array<{ episodes?: unknown[] }> };
      };
      expect(detail.media.seasons[0]?.episodes, '详情保留全量').toHaveLength(20);
      expect(
        (detail.media as { seasonsOmitted?: boolean }).seasonsOmitted,
        '详情不标记摘要',
      ).toBeUndefined();

      // 体积对比：列表应显著小于详情（至少 10 倍）
      const listSize = Buffer.byteLength(listBody, 'utf8');
      const detailSize = Buffer.byteLength(detailBody, 'utf8');
      expect(listSize, `列表 ${listSize}B 应远小于详情 ${detailSize}B`).toBeLessThan(
        detailSize / 10,
      );

      // 进度数字一致：摘要的 watchedEpisodes 之和 = 详情里逐集 status===2 的条数
      const summaryWatched = listSeasons.reduce(
        (sum, season) => sum + Number(season.watchedEpisodes ?? 0),
        0,
      );
      const detailWatched = detail.media.seasons.reduce(
        (sum, season) =>
          sum +
          (season.episodes ?? []).filter((episode) => (episode as { status?: number }).status === 2)
            .length,
        0,
      );
      expect(summaryWatched, '摘要与详情的已看集数一致').toBe(detailWatched);
      // 10 季 × 20 集、偶数集看过 → 每季 10 集
      expect(summaryWatched).toBe(100);
    } finally {
      await app.close();
    }
  });

  test('非剧集类型：seasons 为空数组，摘要不引入多余字段', async () => {
    const { app, base } = await start();
    try {
      await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'movie', title: '电影' }),
      });
      const list = (await (await fetch(`${base}/api/media?limit=1`)).json()) as {
        entries: Array<{ media: { seasons: unknown[] } }>;
      };
      expect(list.entries[0]?.media.seasons).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
