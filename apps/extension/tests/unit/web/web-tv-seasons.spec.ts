import { expect, test } from '@playwright/test';
import {
  duplicateSeasonNumbers,
  isSeasonsPayloadTooLarge,
  seasonsPayloadBytes,
  hasSeasonStatusConflict,
  episodesOf,
  isSeasonWatched,
  nextSeasonNumber,
  regularSeasons,
  seasonTotals,
  seriesProgress,
  specialSeasons,
  toggleEpisodeWatched,
  toggleSeasonWatched,
  watchedEpisodeCount,
} from '@umm/web/movies/tv-seasons';
import type { MediaSeason } from '@umm/contracts/api-media';
import { MEDIA_SEASONS_MAX_BYTES } from '@umm/contracts/media-seasons-limits';

/** 剧集季/集/特别篇派生：特别篇 = season.number 0，不混入正片季统计。 */
test.describe('剧集季派生', () => {
  const seasons: MediaSeason[] = [
    { number: 2, episodeCount: 8 },
    { number: 0, title: '特别篇', episodeCount: 2 },
    { number: 1, episodeCount: 10, title: '第一季' },
  ];

  test('正片季按季号排序，特别篇独立', () => {
    expect(regularSeasons(seasons).map((season) => season.number)).toEqual([1, 2]);
    expect(specialSeasons(seasons)).toHaveLength(1);
    expect(specialSeasons(seasons)[0]?.episodeCount).toBe(2);
  });

  test('总集数统计排除特别篇；特别篇单独累计', () => {
    expect(seasonTotals(seasons)).toEqual({
      seasonCount: 2,
      episodeCount: 18,
      specialEpisodeCount: 2,
    });
    expect(seasonTotals([])).toEqual({ seasonCount: 0, episodeCount: 0, specialEpisodeCount: 0 });
  });

  test('下一个季号 = 当前最大正片季 + 1；无正片季从 1 开始', () => {
    expect(nextSeasonNumber(seasons)).toBe(3);
    expect(nextSeasonNumber([])).toBe(1);
    expect(nextSeasonNumber([{ number: 0, episodeCount: 1 }])).toBe(1);
  });

  test('逐集状态/完成度：整季看完、占位分集、特别篇按集统计', () => {
    const rich: MediaSeason[] = [
      {
        number: 1,
        episodeCount: 3,
        status: 2,
        episodes: [
          { number: 1, status: 2 },
          { number: 2, status: 2 },
          { number: 3, status: 2 },
        ],
      },
      { number: 2, episodeCount: 3, status: 3, episodes: [{ number: 1, status: 2 }] },
      { number: 3, episodeCount: 2, status: 1 },
      {
        number: 0,
        title: '特别篇',
        episodeCount: 2,
        episodes: [
          { number: 1, status: 1 },
          { number: 2, status: 0 },
        ],
      },
    ];
    expect(seriesProgress(rich)).toEqual({
      watchedSeasons: 1,
      seasonCount: 3,
      watchedSpecialEpisodes: 0,
      specialEpisodeCount: 2,
    });
    expect(watchedEpisodeCount(rich[0]!)).toBe(3);
    expect(watchedEpisodeCount(rich[1]!)).toBe(1);
    // 整季 status=2 也可视为完成（无逐集状态时）
    expect(isSeasonWatched({ number: 4, episodeCount: 2, status: 2 })).toBe(true);
    // 只有集数 → 生成占位卡，保证能进集墙
    expect(episodesOf(rich[2]!).map((episode) => episode.number)).toEqual([1, 2]);
  });

  test('逐集标记：看过↔未看，保留其他集状态且不修改入参', () => {
    const source: MediaSeason[] = [
      {
        number: 1,
        episodeCount: 3,
        episodes: [
          { number: 1, status: 2 },
          { number: 2, status: 0 },
          { number: 3, status: 1 },
        ],
      },
      { number: 2, episodeCount: 2 },
    ];
    const next = toggleEpisodeWatched(source, 0, 3);
    expect(next[0]?.episodes?.find((episode) => episode.number === 3)?.status).toBe(2);
    expect(next[0]?.episodes?.find((episode) => episode.number === 1)?.status).toBe(2);
    // 入参不被修改
    expect(source[0]?.episodes?.find((episode) => episode.number === 3)?.status).toBe(1);
    // 只有集数的季：先生成占位明细再标记
    const generated = toggleEpisodeWatched(source, 1, 2);
    expect(generated[1]?.episodes?.map((episode) => episode.status)).toEqual([undefined, 2]);
    // 已是看过 → 取消
    const unwatched = toggleEpisodeWatched(next, 0, 3);
    expect(unwatched[0]?.episodes?.find((episode) => episode.number === 3)?.status).toBe(0);
  });

  test('整季切换：全部置看过/全部置未看，并写 season.status', () => {
    const source: MediaSeason[] = [
      { number: 1, episodeCount: 3, status: 1, episodes: [{ number: 1, status: 2 }] },
      { number: 2, episodeCount: 2 },
    ];
    const watched = toggleSeasonWatched(source, 0);
    expect(watched[0]?.status).toBe(2);
    expect(watched[0]?.episodes?.map((episode) => episode.status)).toEqual([2, 2, 2]);
    expect(source[0]?.status, '入参不变').toBe(1);
    const cleared = toggleSeasonWatched(watched, 0);
    expect(cleared[0]?.status).toBe(0);
    expect(cleared[0]?.episodes?.every((episode) => episode.status === 0)).toBe(true);
  });

  test('重复季号检测：含特别篇 0；无重复返回空', () => {
    expect(
      duplicateSeasonNumbers([
        { number: 1, episodeCount: 1 },
        { number: 2, episodeCount: 1 },
      ]),
    ).toEqual([]);
    expect(
      duplicateSeasonNumbers([
        { number: 1, episodeCount: 1 },
        { number: 1, episodeCount: 2 },
        { number: 0, title: '特别篇', episodeCount: 1 },
        { number: 0, title: '特别篇2', episodeCount: 1 },
      ]).sort((a, b) => a - b),
    ).toEqual([0, 1]);
  });

  test('显式季状态优先：status=2 视为全看、status=0 覆盖逐集看过、冲突可检测', () => {
    const watchedExplicit: MediaSeason = {
      number: 1,
      episodeCount: 2,
      status: 2,
      episodes: [{ number: 1, status: 0 }],
    };
    expect(isSeasonWatched(watchedExplicit)).toBe(true);
    expect(watchedEpisodeCount(watchedExplicit)).toBe(2);
    expect(hasSeasonStatusConflict(watchedExplicit)).toBe(true);

    const unwatchedExplicit: MediaSeason = {
      number: 2,
      episodeCount: 2,
      status: 0,
      episodes: [
        { number: 1, status: 2 },
        { number: 2, status: 2 },
      ],
    };
    expect(isSeasonWatched(unwatchedExplicit)).toBe(false);
    expect(watchedEpisodeCount(unwatchedExplicit)).toBe(0);
    expect(hasSeasonStatusConflict(unwatchedExplicit)).toBe(true);

    // 无显式状态时仍由逐集派生
    const derived: MediaSeason = {
      number: 3,
      episodeCount: 2,
      episodes: [
        { number: 1, status: 2 },
        { number: 2, status: 2 },
      ],
    };
    expect(isSeasonWatched(derived)).toBe(true);
    expect(hasSeasonStatusConflict(derived)).toBe(false);
  });

  test('体积预算：20k 集短标题在预算内；全量长海报超预算', () => {
    const shortTitles = Array.from({ length: 100 }, (_, seasonIndex) => ({
      number: seasonIndex + 1,
      episodeCount: 200,
      episodes: Array.from({ length: 200 }, (_, episodeIndex) => ({
        number: episodeIndex + 1,
        title: `E${episodeIndex + 1}`,
        status: 0,
      })),
    }));
    const shortBytes = seasonsPayloadBytes(shortTitles);
    expect(shortBytes).toBeGreaterThan(100_000);
    expect(isSeasonsPayloadTooLarge(shortTitles)).toBe(false);

    const longPosters = shortTitles.map((season) => ({
      ...season,
      posterUrl: `https://image.example/${'p'.repeat(2000)}`,
      episodes: season.episodes?.map((episode) => ({
        ...episode,
        posterUrl: `https://image.example/${'e'.repeat(2000)}`,
      })),
    }));
    expect(isSeasonsPayloadTooLarge(longPosters), '超预算必须被本地拦下').toBe(true);
    expect(seasonsPayloadBytes(longPosters)).toBeGreaterThan(MEDIA_SEASONS_MAX_BYTES);
    // UTF-8 多字节（中文标题）按真实字节计，不是 code unit 数
    const chinese = [{ number: 1, episodeCount: 1, title: '第一季' }];
    expect(seasonsPayloadBytes(chinese)).toBeGreaterThan(JSON.stringify(chinese).length);
  });
});
