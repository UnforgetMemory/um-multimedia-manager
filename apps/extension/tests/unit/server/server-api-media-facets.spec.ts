import { test, expect } from '@playwright/test';
import { postMedia, shutdown, start } from '../../helpers/server-api-fixtures';

/**
 * GET /api/media/facets + 年份筛选（ADR-127）：按 kind 收窄的题材/年份计数。
 */
test.describe('@umm/server media facets（ADR-127）', () => {
  async function seed(base: string): Promise<void> {
    await postMedia(base, {
      kind: 'movie',
      title: '星际穿越',
      year: 2014,
      genres: ['科幻', '冒险'],
      status: 2,
      links: [{ platform: 'tmdb', providerId: 'facet-157336' }],
    });
    await postMedia(base, {
      kind: 'movie',
      title: '奥本海默',
      year: 2023,
      genres: ['剧情'],
      links: [{ platform: 'tmdb', providerId: 'facet-872585' }],
    });
    await postMedia(base, {
      kind: 'tv',
      title: '黑镜',
      year: 2019,
      genres: ['剧情'],
      links: [{ platform: 'douban', providerId: 'facet-111' }],
    });
  }

  test('facets：全库与 kind 收窄；静态路由不被 /:id 吞', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      const all = (await (await fetch(`${base}/api/media/facets`)).json()) as {
        genres: Array<{ genre: string; count: number }>;
        years: Array<{ year: number; count: number }>;
        platforms: Array<{ platform: string; count: number }>;
      };
      expect(all.genres).toEqual([
        { genre: '剧情', count: 2 },
        { genre: '冒险', count: 1 },
        { genre: '科幻', count: 1 },
      ]);
      expect(all.years).toEqual([
        { year: 2023, count: 1 },
        { year: 2019, count: 1 },
        { year: 2014, count: 1 },
      ]);
      expect(all.platforms).toEqual([
        { platform: 'tmdb', count: 2 },
        { platform: 'douban', count: 1 },
      ]);

      const movies = (await (await fetch(`${base}/api/media/facets?kind=movie`)).json()) as {
        genres: Array<{ genre: string; count: number }>;
        years: Array<{ year: number; count: number }>;
        platforms: Array<{ platform: string; count: number }>;
      };
      expect(movies.genres).toEqual([
        { genre: '冒险', count: 1 },
        { genre: '剧情', count: 1 },
        { genre: '科幻', count: 1 },
      ]);
      expect(movies.years).toEqual([
        { year: 2023, count: 1 },
        { year: 2014, count: 1 },
      ]);
      expect(movies.platforms).toEqual([{ platform: 'tmdb', count: 2 }]);

      expect((await fetch(`${base}/api/media/facets?kind=nope`)).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('年份筛选：精确命中；无命中 0；非法年份 400', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      const hit = (await (await fetch(`${base}/api/media?year=2014`)).json()) as {
        entries: Array<{ media: { title: string } }>;
        total: number;
      };
      expect(hit.total).toBe(1);
      expect(hit.entries[0]?.media.title).toBe('星际穿越');
      const miss = (await (await fetch(`${base}/api/media?year=1999`)).json()) as {
        total: number;
      };
      expect(miss.total).toBe(0);
      expect((await fetch(`${base}/api/media?year=1799`)).status).toBe(400);

      const decade = (await (await fetch(`${base}/api/media?decade=2010&sort=year`)).json()) as {
        entries: Array<{ media: { year: number | null } }>;
        total: number;
      };
      expect(decade.total).toBe(2);
      expect(decade.entries.map((entry) => entry.media.year)).toEqual([2019, 2014]);
      expect((await fetch(`${base}/api/media?decade=2015`)).status).toBe(400);

      const byPlatform = (await (
        await fetch(`${base}/api/media?platform=tmdb&limit=10`)
      ).json()) as {
        entries: Array<{ media: { title: string } }>;
        total: number;
      };
      expect(byPlatform.total).toBe(2);
      expect(byPlatform.entries.map((entry) => entry.media.title).sort()).toEqual([
        '奥本海默',
        '星际穿越',
      ]);
      const byPlatformAndKind = (await (
        await fetch(`${base}/api/media?platform=tmdb&kind=movie`)
      ).json()) as { total: number };
      expect(byPlatformAndKind.total).toBe(2);
      const platformMiss = (await (await fetch(`${base}/api/media?platform=imdb`)).json()) as {
        total: number;
      };
      expect(platformMiss.total).toBe(0);

      const byYear = (await (await fetch(`${base}/api/media?sort=year&limit=10`)).json()) as {
        entries: Array<{ media: { year: number | null } }>;
      };
      expect(byYear.entries.map((entry) => entry.media.year)).toEqual([2023, 2019, 2014]);
    } finally {
      shutdown(app);
    }
  });
});
