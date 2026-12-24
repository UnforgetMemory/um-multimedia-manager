/**
 * 数据仓库视图的纯呈现层（无 Vue 依赖，可单测）：
 * - 概览 → 统计卡 / 分布条（百分比、标签键、稳定排序）；
 * - 事件时间格式化（Intl 按 locale 缓存，与记录视图同口径）。
 *
 * 字典键都是**扁平点号键**（ADR-041），本模块只产出键/数值，文案由组件 t() 解析。
 */
import type { WarehouseOverview } from '@umm/contracts/api-warehouse';

/** 统计卡：labelKey/hintKey 由字典解析，value 已格式化（缺数据显示 —）。 */
export interface WarehouseStatCard {
  key: 'media' | 'records' | 'watched' | 'marks' | 'links' | 'average';
  labelKey: string;
  hintKey: string;
  value: string;
}

/** 分布条：labelKey 优先；platform 这类无字典的原始键用 label。 */
export interface WarehouseDistributionRow {
  key: string;
  labelKey?: string;
  label?: string;
  count: number;
  /** 0–100 的整数百分比（总量为 0 时也是 0，不产生 NaN）。 */
  percent: number;
  /** 追加说明（如类型行的均分），由调用方按字典拼。 */
  average: number | null;
}

/** 活动条：百分比以窗口内最大值为分母（0 事件时全 0），只用于视觉长度。 */
export interface WarehouseActivityRow {
  date: string;
  /** 月-日短标签（UTC 口径，避免本地时区把日期挪一天）。 */
  label: string;
  count: number;
  percent: number;
}

const STATUS_LABEL_KEYS: Record<string, string> = {
  '0': 'status.none',
  '1': 'status.wish',
  '2': 'status.done',
  '3': 'status.doing',
};

const KIND_LABEL_KEYS: Record<string, string> = {
  movie: 'mv.kind.movie',
  tv: 'mv.kind.tv',
  music: 'mv.kind.music',
  book: 'mv.kind.book',
  game: 'mv.kind.game',
  product: 'mv.kind.product',
};

/** 评分均值显示：无评分为 —，其余保留一位小数（与电影墙 hero 同口径）。 */
export function formatAverage(average: number | null): string {
  return average === null ? '—' : average.toFixed(1);
}

/** 概览统计卡（顺序即视觉顺序：规模 → 消费 → 标注/关联 → 均分）。 */
export function buildStatCards(overview: WarehouseOverview): WarehouseStatCard[] {
  return [
    {
      key: 'media',
      labelKey: 'warehouse.stats.media',
      hintKey: 'warehouse.stats.mediaHint',
      value: String(overview.totalMedia),
    },
    {
      key: 'records',
      labelKey: 'warehouse.stats.records',
      hintKey: 'warehouse.stats.recordsHint',
      value: String(overview.totalRecords),
    },
    {
      key: 'watched',
      labelKey: 'warehouse.stats.watched',
      hintKey: 'warehouse.stats.watchedHint',
      value: String(overview.watched),
    },
    {
      key: 'marks',
      labelKey: 'warehouse.stats.marks',
      hintKey: 'warehouse.stats.marksHint',
      value: String(overview.totalMarks),
    },
    {
      key: 'links',
      labelKey: 'warehouse.stats.links',
      hintKey: 'warehouse.stats.linksHint',
      value: String(overview.totalLinks),
    },
    {
      key: 'average',
      labelKey: 'warehouse.stats.average',
      hintKey: 'warehouse.stats.averageHint',
      value: formatAverage(overview.averageRating),
    },
  ];
}

function percentOf(count: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((count / total) * 100);
}

/** 类型分布（按条数倒序，百分比以全部主体数为分母）。 */
export function kindDistribution(overview: WarehouseOverview): WarehouseDistributionRow[] {
  return overview.byKind.map((row) => ({
    key: row.kind,
    labelKey: KIND_LABEL_KEYS[row.kind] ?? `mv.kind.${row.kind}`,
    count: row.count,
    percent: percentOf(row.count, overview.totalMedia),
    average: row.average,
  }));
}

/** 观看状态分布（固定 0..3 四档，字典键与状态徽章同源）。 */
export function statusDistribution(overview: WarehouseOverview): WarehouseDistributionRow[] {
  return overview.byStatus.map((row) => ({
    key: row.key,
    labelKey: STATUS_LABEL_KEYS[row.key] ?? `status.${row.key}`,
    count: row.count,
    percent: percentOf(row.count, overview.totalMedia),
    average: null,
  }));
}

/** 平台分布（平台名是数据而非字典键；百分比以全部 provider 关联数为分母）。 */
export function platformDistribution(overview: WarehouseOverview): WarehouseDistributionRow[] {
  const total = overview.totalLinks;
  return overview.byPlatform.map((row) => ({
    key: row.key,
    label: row.key,
    count: row.count,
    percent: percentOf(row.count, total),
    average: null,
  }));
}

/** 评分分布：0–10 固定 11 档，百分比以全部主体数为分母。 */
export function ratingDistribution(overview: WarehouseOverview): WarehouseDistributionRow[] {
  return overview.byRating.map((row) => ({
    key: String(row.rating),
    label: String(row.rating),
    count: row.count,
    percent: percentOf(row.count, overview.totalMedia),
    average: null,
  }));
}

/** 年份分布（Top 10）：条长按窗口最大值归一，计数是真实条目数。 */
export function yearDistribution(overview: WarehouseOverview): WarehouseDistributionRow[] {
  const max = Math.max(1, ...overview.byYear.map((row) => row.count));
  return overview.byYear.map((row) => ({
    key: String(row.year),
    label: String(row.year),
    count: row.count,
    percent: Math.round((row.count / max) * 100),
    average: null,
  }));
}

/** 题材分布（Top 10）：条长按窗口最大值归一（一个条目可带多个题材）。 */
export function genreDistribution(overview: WarehouseOverview): WarehouseDistributionRow[] {
  const max = Math.max(1, ...overview.topGenres.map((row) => row.count));
  return overview.topGenres.map((row) => ({
    key: row.genre,
    label: row.genre,
    count: row.count,
    percent: Math.round((row.count / max) * 100),
    average: null,
  }));
}

/** 近 7 日活动（最早→最新；缺日已由服务端补 0）。 */
export function activityDistribution(overview: WarehouseOverview): WarehouseActivityRow[] {
  const max = Math.max(1, ...overview.activity.map((day) => day.count));
  return overview.activity.map((day) => ({
    date: day.date,
    label: day.date.slice(5),
    count: day.count,
    percent: Math.round((day.count / max) * 100),
  }));
}

/** 事件时间：同 locale 复用 Intl（构造昂贵；与 records-view 的缓存策略一致）。 */
export type EventTimeFormatter = (locale: string, iso: string) => string;

export type EventTimeFormatterFactory = (locale: string) => Intl.DateTimeFormat;

export function createEventTimeFormatter(
  factory: EventTimeFormatterFactory = (locale) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }),
): EventTimeFormatter {
  const cache = new Map<string, Intl.DateTimeFormat>();
  return (locale, iso) => {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return iso;
    let formatter = cache.get(locale);
    if (!formatter) {
      formatter = factory(locale);
      cache.set(locale, formatter);
    }
    return formatter.format(ms);
  };
}

/** 搜索命中来源的字典键（media / record）。显式字面量表：i18n 使用守卫按字面量判引用。 */
const SOURCE_LABEL_KEYS: Record<'media' | 'record', string> = {
  media: 'warehouse.source.media',
  record: 'warehouse.source.record',
};

export function sourceLabelKey(source: 'media' | 'record'): string {
  return SOURCE_LABEL_KEYS[source];
}
