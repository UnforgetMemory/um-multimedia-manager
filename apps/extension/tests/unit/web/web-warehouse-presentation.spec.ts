import { test, expect } from '@playwright/test';
import type { WarehouseOverview } from '@umm/contracts/api-warehouse';
import {
  activityDistribution,
  buildStatCards,
  createEventTimeFormatter,
  formatAverage,
  genreDistribution,
  kindDistribution,
  platformDistribution,
  ratingDistribution,
  sourceLabelKey,
  statusDistribution,
  yearDistribution,
} from '@umm/web/warehouse/presentation';

/**
 * 数据仓库呈现层的纯函数（web e2e 覆盖渲染；这里钉住口径）：
 * 百分比分母（主体数 vs 关联数）、缺数据占位、固定四档状态、格式化缓存。
 */

const overview: WarehouseOverview = {
  totalMedia: 4,
  totalRecords: 7,
  totalLinks: 5,
  totalMarks: 2,
  watched: 2,
  averageRating: 7.25,
  eventCount: 9,
  activity: [
    { date: '2026-12-05', count: 0 },
    { date: '2026-12-06', count: 1 },
    { date: '2026-12-07', count: 0 },
    { date: '2026-12-08', count: 2 },
    { date: '2026-12-09', count: 0 },
    { date: '2026-12-10', count: 0 },
    { date: '2026-12-11', count: 6 },
  ],
  byRating: [
    { rating: 0, count: 1 },
    { rating: 1, count: 0 },
    { rating: 2, count: 0 },
    { rating: 3, count: 0 },
    { rating: 4, count: 0 },
    { rating: 5, count: 0 },
    { rating: 6, count: 0 },
    { rating: 7, count: 0 },
    { rating: 8, count: 2 },
    { rating: 9, count: 0 },
    { rating: 10, count: 1 },
  ],
  byYear: [
    { year: 2023, count: 2 },
    { year: 2014, count: 1 },
  ],
  topGenres: [
    { genre: '科幻', count: 3 },
    { genre: '剧情', count: 1 },
  ],
  topRated: [{ id: 'm1', title: '星际穿越', year: 2014, rating: 9, posterUrl: null }],
  byKind: [
    { kind: 'movie', count: 3, watched: 2, average: 7.5 },
    { kind: 'tv', count: 1, watched: 0, average: null },
  ],
  byStatus: [
    { key: '0', count: 1 },
    { key: '1', count: 1 },
    { key: '2', count: 2 },
    { key: '3', count: 0 },
  ],
  byPlatform: [
    { key: 'tmdb', count: 3 },
    { key: 'douban', count: 2 },
  ],
};

test.describe('数据仓库呈现层', () => {
  test('统计卡：六项口径与缺数据占位', () => {
    expect(buildStatCards(overview).map((card) => card.value)).toEqual([
      '4',
      '7',
      '2',
      '2',
      '5',
      '7.3',
    ]);
    const empty = buildStatCards({ ...overview, averageRating: null });
    expect(empty.find((card) => card.key === 'average')?.value).toBe('—');
    expect(formatAverage(8)).toBe('8.0');
    expect(formatAverage(null)).toBe('—');
  });

  test('类型分布：百分比以主体总数为分母，保留均分（null 不伪造 0）', () => {
    const rows = kindDistribution(overview);
    expect(rows).toEqual([
      { key: 'movie', labelKey: 'mv.kind.movie', count: 3, percent: 75, average: 7.5 },
      { key: 'tv', labelKey: 'mv.kind.tv', count: 1, percent: 25, average: null },
    ]);
    expect(kindDistribution({ ...overview, totalMedia: 0 })[0]?.percent).toBe(0);
  });

  test('状态分布：固定 0..3 四档，标签键与状态徽章同源', () => {
    const rows = statusDistribution(overview);
    expect(rows.map((row) => row.labelKey)).toEqual([
      'status.none',
      'status.wish',
      'status.done',
      'status.doing',
    ]);
    expect(rows.map((row) => row.percent)).toEqual([25, 25, 50, 0]);
  });

  test('平台分布：百分比以关联总数为分母（不是主体数）', () => {
    const rows = platformDistribution(overview);
    expect(rows).toEqual([
      { key: 'tmdb', label: 'tmdb', count: 3, percent: 60, average: null },
      { key: 'douban', label: 'douban', count: 2, percent: 40, average: null },
    ]);
    expect(platformDistribution({ ...overview, totalLinks: 0 })[0]?.percent).toBe(0);
  });

  test('活动分布：7 档、月-日短标签、百分比以窗口最大值为分母', () => {
    const rows = activityDistribution(overview);
    expect(rows).toHaveLength(7);
    expect(rows.map((row) => row.label)).toEqual([
      '12-05',
      '12-06',
      '12-07',
      '12-08',
      '12-09',
      '12-10',
      '12-11',
    ]);
    expect(rows.map((row) => row.percent)).toEqual([0, 17, 0, 33, 0, 0, 100]);
    expect(
      activityDistribution({
        ...overview,
        eventCount: 0,
        activity: overview.activity.map((day) => ({ ...day, count: 0 })),
      }).every((row) => row.percent === 0),
    ).toBe(true);
  });

  test('评分分布：固定 11 档、百分比以全部主体数为分母', () => {
    const rows = ratingDistribution(overview);
    expect(rows).toHaveLength(11);
    expect(rows.map((row) => row.label)).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
    ]);
    expect(rows.filter((row) => row.count > 0)).toEqual([
      { key: '0', label: '0', count: 1, percent: 25, average: null },
      { key: '8', label: '8', count: 2, percent: 50, average: null },
      { key: '10', label: '10', count: 1, percent: 25, average: null },
    ]);
  });

  test('年份/题材分布：条长按窗口最大值归一；空数据不 NaN', () => {
    expect(yearDistribution(overview)).toEqual([
      { key: '2023', label: '2023', count: 2, percent: 100, average: null },
      { key: '2014', label: '2014', count: 1, percent: 50, average: null },
    ]);
    expect(genreDistribution(overview)).toEqual([
      { key: '科幻', label: '科幻', count: 3, percent: 100, average: null },
      { key: '剧情', label: '剧情', count: 1, percent: 33, average: null },
    ]);
    expect(yearDistribution({ ...overview, byYear: [] })).toEqual([]);
    expect(genreDistribution({ ...overview, topGenres: [] })).toEqual([]);
  });

  test('来源字典键与事件时间格式化（Intl 按 locale 只构造一次；非法 ISO 原样）', () => {
    expect(sourceLabelKey('media')).toBe('warehouse.source.media');
    expect(sourceLabelKey('record')).toBe('warehouse.source.record');

    const created: string[] = [];
    const format = createEventTimeFormatter((locale) => {
      created.push(locale);
      return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
    });
    const first = format('zh-CN', '2026-12-01T10:00:00.000Z');
    const second = format('zh-CN', '2026-12-02T10:00:00.000Z');
    format('en', '2026-12-03T10:00:00.000Z');
    expect(first).not.toBe('');
    expect(second).not.toBe('');
    expect(created).toEqual(['zh-CN', 'en']);
    expect(format('zh-CN', 'not-a-date')).toBe('not-a-date');
  });
});
