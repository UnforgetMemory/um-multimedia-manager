/**
 * 概览仪表台的纯统计层。
 *
 * 为什么不在这里引 Vue/store：指标口径（近 30 天趋势、状态构成、评分分布、星期活跃等）
 * 需要可单测、可复用；UI 只负责把结果画出来。时间基准由调用方传入（便于测试固定 now）。
 */

export interface AnalyticsRecord {
  status: number;
  rating: number;
  updatedAt?: string;
  type?: string;
  provider?: string;
  storeName?: string;
}

export interface AnalyticsAdultItem {
  rating: number;
  updatedAt: string;
  source: string;
}

export function formatPercent(ratio: number): string {
  const percent = Number((ratio * 100).toFixed(2));
  return `${ratio < 1 && percent === 100 ? 99.99 : percent}%`;
}

export interface AnalyticsInput {
  records: readonly AnalyticsRecord[];
  adultAvItems: readonly AnalyticsAdultItem[];
  /** 时间基准；缺省当前时间。 */
  now?: Date;
}

export interface KpiSummary {
  total: number;
  watched: number;
  wish: number;
  doing: number;
  rated: number;
  /** 平均评分（仅计 >0 的评分；无评分时为 0）。 */
  avgRating: number;
  /** 近 30 天内有记录的天数。 */
  activeDays: number;
  /** 出现过的平台数。 */
  platforms: number;
  /** 当前连续活跃天数（含今天；今天无记录则为 0）。 */
  streak: number;
  /** 完成率（watched / total，0..1）。 */
  completionRate: number;
  /** 评分覆盖率（rated / total，0..1）。 */
  ratingCoverage: number;
  /** 近 7 天与上一个 7 天的记录数（用于环比）。 */
  last7: number;
  prev7: number;
}

export interface TrendPoint {
  /** 本地日期 key：YYYY-MM-DD */
  date: string;
  /** 展示用短标签：M/D */
  label: string;
  count: number;
}

export interface Segment {
  key: string;
  count: number;
}

export interface RatingBucket {
  rating: number;
  count: number;
}

export interface WeekdayBucket {
  /** 0=周日 … 6=周六 */
  index: number;
  count: number;
}

export interface DashboardData {
  kpis: KpiSummary;
  trend30: TrendPoint[];
  /** 按展示顺序：已看 / 在看 / 想看 / 未标记 */
  status: Segment[];
  types: Segment[];
  platforms: Segment[];
  /** rating 1..10 的分布 */
  ratings: RatingBucket[];
  /** 近 90 天按星期的活跃次数（周日→周六） */
  weekdays: WeekdayBucket[];
}

const DAY_MS = 86400000;

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/** 本地日历日期的 UTC 序号；相邻日期恒差 1，不受 DST 的 23/25 小时日影响。 */
function localDayOrdinal(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

function normalizeType(record: AnalyticsRecord): string {
  const type = (record.type ?? '').trim();
  return type || 'other';
}

function platformOf(record: AnalyticsRecord): string {
  const provider = (record.provider ?? '').trim();
  if (provider) return provider;
  return (record.storeName ?? '').replace(/_records$/, '') || 'unknown';
}

/** 记录 + 成人收藏合并后的「事件时间」列表（仅保留合法时间戳）。 */
function timestamps(input: AnalyticsInput): string[] {
  const out: string[] = [];
  for (const record of input.records) {
    if (record.updatedAt) out.push(record.updatedAt);
  }
  for (const item of input.adultAvItems) {
    if (item.updatedAt) out.push(item.updatedAt);
  }
  return out.filter((ts) => !Number.isNaN(new Date(ts).getTime()));
}

/** 计算概览仪表台全部指标（纯函数；不读时钟，now 缺省才用当前时间）。 */
export function computeDashboardData(input: AnalyticsInput): DashboardData {
  const now = input.now ?? new Date();
  const todayOrdinal = localDayOrdinal(now);
  const records = input.records ?? [];
  const adultAvItems = input.adultAvItems ?? [];

  const total = records.length + adultAvItems.length;
  let watched = adultAvItems.length;
  let wish = 0;
  let doing = 0;
  for (const record of records) {
    if (record.status === 2) watched += 1;
    else if (record.status === 3) doing += 1;
    else if (record.status === 1) wish += 1;
  }
  const none = Math.max(0, total - watched - doing - wish);

  const ratingValues: number[] = [];
  for (const record of records) {
    if (Number.isFinite(record.rating) && record.rating > 0) ratingValues.push(record.rating);
  }
  for (const item of adultAvItems) {
    if (Number.isFinite(item.rating) && item.rating > 0) ratingValues.push(item.rating);
  }
  const rated = ratingValues.length;
  const avgRating =
    rated === 0
      ? 0
      : Math.round((ratingValues.reduce((sum, value) => sum + value, 0) / rated) * 10) / 10;

  const timestampsList = timestamps(input);
  const activeDateKeys = new Set<string>();
  for (const ts of timestampsList) {
    const d = new Date(ts);
    const daysAgo = todayOrdinal - localDayOrdinal(d);
    if (daysAgo >= 0 && daysAgo <= 29) activeDateKeys.add(localDateKey(d));
  }

  // 近 30 天趋势：按日计数（含今天）。
  const trendMap = new Map<string, number>();
  for (const ts of timestampsList)
    trendMap.set(localDateKey(new Date(ts)), (trendMap.get(localDateKey(new Date(ts))) ?? 0) + 1);
  const trend30: TrendPoint[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = localDateKey(d);
    trend30.push({
      date: key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      count: trendMap.get(key) ?? 0,
    });
  }

  // 媒体类型构成：records 用类型字段（上游已把 bilibili/youtube 归一为 video），成人收藏记 jav。
  const typeMap = new Map<string, number>();
  for (const record of records) {
    const type = normalizeType(record);
    typeMap.set(type, (typeMap.get(type) ?? 0) + 1);
  }
  if (adultAvItems.length > 0) typeMap.set('jav', (typeMap.get('jav') ?? 0) + adultAvItems.length);

  // 平台构成。
  const platformMap = new Map<string, number>();
  for (const record of records) {
    const platform = platformOf(record);
    platformMap.set(platform, (platformMap.get(platform) ?? 0) + 1);
  }
  for (const item of adultAvItems) {
    platformMap.set(item.source, (platformMap.get(item.source) ?? 0) + 1);
  }

  // 评分分布：1..10（rating 0 = 未评分，不计）。
  const ratings: RatingBucket[] = Array.from({ length: 10 }, (_, index) => ({
    rating: index + 1,
    count: 0,
  }));
  for (const value of ratingValues) {
    const bucket = ratings[Math.min(9, Math.max(0, Math.round(value) - 1))];
    if (bucket) bucket.count += 1;
  }

  // 近 90 天按星期活跃。
  const weekdays: WeekdayBucket[] = Array.from({ length: 7 }, (_, index) => ({ index, count: 0 }));
  for (const ts of timestampsList) {
    const d = new Date(ts);
    const daysAgo = todayOrdinal - localDayOrdinal(d);
    if (daysAgo < 0 || daysAgo > 89) continue;
    const bucket = weekdays[d.getDay()];
    if (bucket) bucket.count += 1;
  }

  // 活跃日集合（全部时间，用于连续活跃天数）与近两周计数（用于环比）。
  const allActiveKeys = new Set<string>();
  let last7 = 0;
  let prev7 = 0;
  for (const ts of timestampsList) {
    const d = new Date(ts);
    const daysAgo = todayOrdinal - localDayOrdinal(d);
    if (daysAgo >= 0 && daysAgo <= 6) last7 += 1;
    else if (daysAgo >= 7 && daysAgo <= 13) prev7 += 1;
    allActiveKeys.add(localDateKey(d));
  }
  let streak = 0;
  for (let i = 0; i < 3650; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if (!allActiveKeys.has(localDateKey(d))) break;
    streak += 1;
  }

  const sortSegments = (map: Map<string, number>): Segment[] =>
    [...map.entries()]
      .map(([key, count]) => ({ key, count }))
      .filter((segment) => segment.count > 0)
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

  return {
    kpis: {
      total,
      watched,
      wish,
      doing,
      rated,
      avgRating,
      activeDays: activeDateKeys.size,
      platforms: platformMap.size,
      streak,
      completionRate: total === 0 ? 0 : watched / total,
      ratingCoverage: total === 0 ? 0 : rated / total,
      last7,
      prev7,
    },
    trend30,
    status: [
      { key: 'watched', count: watched },
      { key: 'doing', count: doing },
      { key: 'wish', count: wish },
      { key: 'none', count: none },
    ].filter((segment) => segment.count > 0),
    types: sortSegments(typeMap),
    platforms: sortSegments(platformMap),
    ratings,
    weekdays,
  };
}
