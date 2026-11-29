import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  computeDashboardData,
  formatPercent,
  type DashboardData,
} from '@/feature/analytics/dashboard-data';

/** 在独立进程设置 TZ；Windows 还需显式赋值才能刷新 Date 的本地时区。 */
function computeInNewYork(
  dateParts: [number, number, number],
  recordDaysAgo: number[],
  adultDaysAgo: number[] = [],
): DashboardData {
  const moduleUrl = new URL('../../src/feature/analytics/dashboard-data.ts', import.meta.url).href;
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      '--input-type=module',
      '--eval',
      `
        process.env.TZ = 'America/New_York';
        const { strict: assert } = await import('node:assert');
        assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, 'America/New_York');
        const { computeDashboardData } = await import(${JSON.stringify(moduleUrl)});
        const now = new Date(...${JSON.stringify([...dateParts, 12])});
        const timestamp = (daysAgo) => new Date(
          now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 12,
        ).toISOString();
        const data = computeDashboardData({
          now,
          records: ${JSON.stringify(recordDaysAgo)}.map((daysAgo) => ({
            status: 2, rating: 8, updatedAt: timestamp(daysAgo), provider: 'douban',
          })),
          adultAvItems: ${JSON.stringify(adultDaysAgo)}.map((daysAgo) => ({
            rating: 6, updatedAt: timestamp(daysAgo), source: 'javdb',
          })),
        });
        process.stdout.write(JSON.stringify(data));
      `,
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, TZ: 'America/New_York' },
      timeout: 15000,
    },
  );
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as DashboardData;
}

/**
 * 概览仪表台纯统计层（无 Vue/chrome）：指标口径必须可测试、可复算。
 * 时间基准固定为 2026-11-07（周六），避免依赖真实时钟。
 */

const NOW = new Date(2026, 10, 7, 12, 0, 0); // 2026-11-07 周六

test('百分比保留两位小数且不把未完成比例显示成 100%', () => {
  expect(formatPercent(28625 / 28678)).toBe('99.82%');
  expect(formatPercent(1)).toBe('100%');
  expect(formatPercent(0.999999)).toBe('99.99%');
});

function isoDaysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 86400000).toISOString();
}

const INPUT = {
  now: NOW,
  records: [
    { status: 2, rating: 8, updatedAt: isoDaysAgo(0), type: 'movie', provider: 'douban' },
    { status: 3, rating: 7, updatedAt: isoDaysAgo(1), type: 'tv', provider: 'imdb' },
    { status: 1, rating: 0, updatedAt: isoDaysAgo(10), type: 'book', provider: 'douban' },
    { status: 2, rating: 9, updatedAt: isoDaysAgo(40), type: 'music', provider: 'neodb' },
    { status: 2, rating: 0, updatedAt: isoDaysAgo(100), type: 'game', provider: 'bangumi' },
  ],
  adultAvItems: [
    { rating: 6, updatedAt: isoDaysAgo(2), source: 'javdb' },
    { rating: 0, updatedAt: isoDaysAgo(3), source: 'sehuatang' },
  ],
};

test.describe('概览仪表台统计层', () => {
  test('KPI：总量/已看/想看/在看/评分/活跃天数/平台数口径', () => {
    const { kpis } = computeDashboardData(INPUT);
    expect(kpis.total).toBe(7);
    // 已看 = records status=2(3) + 成人收藏(2)
    expect(kpis.watched).toBe(5);
    expect(kpis.doing).toBe(1);
    expect(kpis.wish).toBe(1);
    // 评分 >0：8/7/9/6 → 平均 7.5
    expect(kpis.rated).toBe(4);
    expect(kpis.avgRating).toBe(7.5);
    // 近 30 天：今天、-1、-2、-3、-10 共 5 天
    expect(kpis.activeDays).toBe(5);
    expect(kpis.platforms).toBe(6);
  });

  test('趋势：30 个点、末点为今天、边界外不计入', () => {
    const { trend30 } = computeDashboardData(INPUT);
    expect(trend30).toHaveLength(30);
    expect(trend30[0]?.date).toBe('2026-10-09');
    expect(trend30[29]?.date).toBe('2026-11-07');
    // 今天 1 条；-1/-2/-3/-10 各 1 条；-40/-100 不计入
    expect(trend30[29]?.count).toBe(1);
    expect(trend30.reduce((sum, point) => sum + point.count, 0)).toBe(5);
  });

  test('构成：状态（成人计入已看）、类型（成人记 jav）、平台排序', () => {
    const data = computeDashboardData(INPUT);
    expect(data.status).toEqual([
      { key: 'watched', count: 5 },
      { key: 'doing', count: 1 },
      { key: 'wish', count: 1 },
    ]);
    expect(data.types[0]).toEqual({ key: 'jav', count: 2 });
    expect(data.types.map((segment) => segment.key)).toEqual([
      'jav',
      'book',
      'game',
      'movie',
      'music',
      'tv',
    ]);
    expect(data.platforms.map((segment) => segment.key)).toEqual([
      'douban',
      'bangumi',
      'imdb',
      'javdb',
      'neodb',
      'sehuatang',
    ]);
  });

  test('洞察：连续活跃、完成率、评分覆盖率与两周环比', () => {
    const { kpis } = computeDashboardData(INPUT);
    // 今天 / -1 / -2 / -3 连续活跃，-4 缺席即断
    expect(kpis.streak).toBe(4);
    // 已看 5 / 总量 7；评分 4 / 总量 7
    expect(kpis.completionRate).toBeCloseTo(5 / 7, 5);
    expect(kpis.ratingCoverage).toBeCloseTo(4 / 7, 5);
    // 近 7 天：0/-1/-2/-3 共 4；前 7 天：-10 共 1
    expect(kpis.last7).toBe(4);
    expect(kpis.prev7).toBe(1);
  });

  test('评分分布：1..10 十个桶；星期活跃按周日→周六', () => {
    const data = computeDashboardData(INPUT);
    expect(data.ratings).toHaveLength(10);
    expect(data.ratings.map((bucket) => bucket.count)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 0]);
    // 近 90 天：周六(今天)、周五、周四、周三×2、周一（-40）
    expect(data.weekdays.map((bucket) => bucket.count)).toEqual([0, 1, 0, 2, 1, 1, 1]);
  });

  test('纽约春季 DST：趋势逐日不跳日，连续活跃与两周环比按日历计数', () => {
    const data = computeInNewYork(
      [2026, 2, 10],
      Array.from({ length: 29 }, (_, i) => i),
      [29],
    );
    const expectedDates = Array.from({ length: 30 }, (_, i) =>
      new Date(Date.UTC(2026, 1, 9 + i)).toISOString().slice(0, 10),
    );
    expect(data.trend30.map((point) => point.date)).toEqual(expectedDates);
    expect(data.trend30.every((point) => point.count === 1)).toBe(true);
    expect(data.trend30.slice(-4).map((point) => point.label)).toEqual([
      '3/7',
      '3/8',
      '3/9',
      '3/10',
    ]);
    expect(data.kpis.activeDays).toBe(30);
    expect(data.kpis.streak).toBe(30);
    expect(data.kpis.last7).toBe(7);
    expect(data.kpis.prev7).toBe(7);
    expect(data.weekdays.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(30);
  });

  for (const { season, dateParts } of [
    { season: '春季', dateParts: [2026, 2, 10] as [number, number, number] },
    { season: '秋季', dateParts: [2026, 10, 3] as [number, number, number] },
  ]) {
    test(`纽约${season} DST：30/90 天窗口含第 29/89 天、排除第 30/90 天`, () => {
      const data = computeInNewYork(dateParts, [29, 30, 89, 90], [29, 89]);
      expect(data.kpis.activeDays).toBe(1);
      expect(data.trend30[0]?.count).toBe(2);
      expect(data.trend30.reduce((sum, point) => sum + point.count, 0)).toBe(2);
      expect(data.weekdays.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(5);
      expect(data.kpis.streak).toBe(0);
      expect(data.kpis.last7).toBe(0);
      expect(data.kpis.prev7).toBe(0);
    });
  }

  test('未来日期不计活跃日/星期/趋势/环比，但仍参与总量与评分聚合', () => {
    const data = computeInNewYork([2026, 2, 10], [0, -1, -30], [0, -2]);
    expect(data.kpis.total).toBe(5);
    expect(data.kpis.watched).toBe(5);
    expect(data.kpis.rated).toBe(5);
    expect(data.kpis.avgRating).toBe(7.2);
    expect(data.kpis.activeDays).toBe(1);
    expect(data.kpis.streak).toBe(1);
    expect(data.kpis.last7).toBe(2);
    expect(data.kpis.prev7).toBe(0);
    expect(data.trend30.reduce((sum, point) => sum + point.count, 0)).toBe(2);
    expect(data.weekdays.map((bucket) => bucket.count)).toEqual([0, 0, 2, 0, 0, 0, 0]);
    expect(data.platforms).toEqual([
      { key: 'douban', count: 3 },
      { key: 'javdb', count: 2 },
    ]);
  });

  test('今天晚于 now 的时间戳仍按同一日聚合', () => {
    const data = computeDashboardData({
      now: NOW,
      records: [{ status: 2, rating: 0, updatedAt: new Date(2026, 10, 7, 23).toISOString() }],
      adultAvItems: [],
    });
    expect(data.kpis.activeDays).toBe(1);
    expect(data.kpis.streak).toBe(1);
    expect(data.kpis.last7).toBe(1);
    expect(data.trend30[29]?.count).toBe(1);
    expect(data.weekdays[6]?.count).toBe(1);
  });

  test('空数据：所有值为 0 且不抛错；trend 仍有 30 天', () => {
    const data = computeDashboardData({ records: [], adultAvItems: [], now: NOW });
    expect(data.kpis).toEqual({
      total: 0,
      watched: 0,
      wish: 0,
      doing: 0,
      rated: 0,
      avgRating: 0,
      activeDays: 0,
      platforms: 0,
      streak: 0,
      completionRate: 0,
      ratingCoverage: 0,
      last7: 0,
      prev7: 0,
    });
    expect(data.trend30).toHaveLength(30);
    expect(data.status).toEqual([]);
    expect(data.types).toEqual([]);
    expect(data.platforms).toEqual([]);
    expect(data.ratings.every((bucket) => bucket.count === 0)).toBe(true);
    expect(data.weekdays).toHaveLength(7);
  });
});
