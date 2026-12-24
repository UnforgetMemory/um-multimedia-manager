/**
 * 数据仓库底座的分析/搜索面（ADR-118「分析搜索业务」）。
 *
 * 纪律：只读；SQL 全参数化；动态表名先经 store-tables 白名单校验再带引号拼接
 * （SQLite 表名不可参数化）。分析能力以查询层实现，复用既有表（Evolution First）；
 * 响应形状由 `@umm/contracts/api-warehouse` 的 zod schema 反推，本文件不另立类型。
 */
import type { SqliteDatabase } from '@umm/database/open';
import { isTableName } from '@umm/database/store-tables';
import type { WarehouseOverview, WarehouseSearchHit } from '@umm/contracts/api-warehouse';

/** SQLite 整数/浮点列取回后统一按 number 处理（better-sqlite3 已转换）。 */
export type StatRow = { key: string; count: number };

function roundAverage(value: number | null): number | null {
  return value === null ? null : Number(value.toFixed(2));
}

function count(db: SqliteDatabase, sql: string, ...params: unknown[]): number {
  return (db.prepare(sql).get(...params) as { n: number }).n;
}

/** 活动聚合窗口（天）：与 Web 面板的 7 档一致。 */
export const ACTIVITY_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * 持久化 outbox 的活动切片（UTC 按日，固定 7 档、缺日补 0）。
 * `eventCount` 是全量事件数（含 7 天前），活动条只统计窗口内。
 */
function activityStats(
  db: SqliteDatabase,
  now: Date,
): { eventCount: number; activity: Array<{ date: string; count: number }> } {
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Array.from({ length: ACTIVITY_DAYS }, (_, index) =>
    utcDay(new Date(todayUtc - (ACTIVITY_DAYS - 1 - index) * DAY_MS)),
  );
  const rows = db
    .prepare(
      `SELECT substr(at, 1, 10) AS date, COUNT(*) AS count
         FROM flow_event
        WHERE at >= ?
        GROUP BY date`,
    )
    .all(`${days[0]}T00:00:00.000Z`) as Array<{ date: string; count: number }>;
  const counts = new Map(rows.map((row) => [row.date, row.count]));
  return {
    eventCount: count(db, 'SELECT COUNT(*) AS n FROM flow_event'),
    activity: days.map((date) => ({ date, count: counts.get(date) ?? 0 })),
  };
}

/**
 * 全库概览：主体统计 + 按类型/状态/平台切片 + 镜像行数。
 *
 * - `watched` 只认 status=2（域 Status.DONE；1=想看、3=在做）；
 * - `byStatus` 固定输出 0..3 四档（缺档补 0，前端无需自己补齐）；
 * - `byKind` / `byPlatform` 按条数倒序、同数按键升序（稳定输出，便于快照断言）。
 */
export function getOverview(
  db: SqliteDatabase,
  tables: readonly string[],
  now: Date = new Date(),
): WarehouseOverview {
  const totalMedia = count(db, 'SELECT COUNT(*) AS n FROM media');
  const watched = count(db, 'SELECT COUNT(*) AS n FROM media WHERE status = 2');
  const averageRow = db
    .prepare('SELECT AVG(rating) AS average FROM media WHERE rating > 0')
    .get() as { average: number | null };

  const kindRows = db
    .prepare(
      `SELECT kind,
              COUNT(*) AS count,
              COALESCE(SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END), 0) AS watched,
              AVG(CASE WHEN rating > 0 THEN rating END) AS average
         FROM media
        GROUP BY kind
        ORDER BY count DESC, kind ASC`,
    )
    .all() as Array<{ kind: string; count: number; watched: number; average: number | null }>;

  const statusRows = db
    .prepare('SELECT status AS key, COUNT(*) AS count FROM media GROUP BY status')
    .all() as Array<{ key: number; count: number }>;
  const statusCounts = new Map(statusRows.map((row) => [Number(row.key), row.count]));
  const byStatus: StatRow[] = [0, 1, 2, 3].map((code) => ({
    key: String(code),
    count: statusCounts.get(code) ?? 0,
  }));

  const byPlatform = db
    .prepare(
      `SELECT platform AS key, COUNT(*) AS count
         FROM media_provider_link
        GROUP BY platform
        ORDER BY count DESC, key ASC`,
    )
    .all() as StatRow[];

  const ratingRows = db
    .prepare('SELECT rating, COUNT(*) AS count FROM media GROUP BY rating')
    .all() as Array<{ rating: number; count: number }>;
  const ratingCounts = new Map(ratingRows.map((row) => [Number(row.rating), row.count]));
  const byRating = Array.from({ length: 11 }, (_, rating) => ({
    rating,
    count: ratingCounts.get(rating) ?? 0,
  }));

  const byYear = db
    .prepare(
      `SELECT year, COUNT(*) AS count
         FROM media
        WHERE year IS NOT NULL
        GROUP BY year
        ORDER BY count DESC, year DESC
        LIMIT 10`,
    )
    .all() as Array<{ year: number; count: number }>;

  const topGenres = db
    .prepare(
      `SELECT je.value AS genre, COUNT(*) AS count
         FROM media,
              json_each(
                CASE
                  WHEN json_valid(genres) = 1 THEN
                    CASE WHEN json_type(genres) = 'array' THEN genres ELSE '[]' END
                  ELSE '[]'
                END
              ) AS je
        WHERE typeof(je.value) = 'text' AND je.value <> ''
        GROUP BY je.value
        ORDER BY count DESC, genre ASC
        LIMIT 10`,
    )
    .all() as Array<{ genre: string; count: number }>;

  const topRated = db
    .prepare(
      `SELECT id, COALESCE(title, originalTitle, id) AS title, year, rating, posterUrl
         FROM media
        WHERE rating > 0
        ORDER BY rating DESC, updatedAt DESC, id ASC
        LIMIT 5`,
    )
    .all() as Array<{
    id: string;
    title: string;
    year: number | null;
    rating: number;
    posterUrl: string | null;
  }>;

  let totalRecords = 0;
  for (const table of tables) {
    if (!isTableName(table)) continue;
    totalRecords += count(db, `SELECT COUNT(*) AS n FROM "${table}"`);
  }

  const activity = activityStats(db, now);
  return {
    totalMedia,
    totalRecords,
    totalLinks: count(db, 'SELECT COUNT(*) AS n FROM media_provider_link'),
    totalMarks: count(db, 'SELECT COUNT(*) AS n FROM marks'),
    watched,
    averageRating: roundAverage(averageRow.average),
    eventCount: activity.eventCount,
    activity: activity.activity,
    byRating,
    byYear,
    topGenres,
    topRated,
    byKind: kindRows.map((row) => ({ ...row, average: roundAverage(row.average) })),
    byStatus,
    byPlatform,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** 记录键的类型前缀（`movie::1292052` → `movie`）；形不合规返回 null。 */
function kindFromKey(key: string): string | null {
  const sep = key.indexOf('::');
  return sep > 0 ? key.slice(0, sep) : null;
}

export interface WarehouseSearchOptions {
  /** 合并结果集的分页偏移（默认 0）。 */
  offset?: number;
  /** 来源过滤；默认 all。 */
  source?: 'all' | 'media' | 'record';
}

export interface WarehouseSearchResult {
  hits: WarehouseSearchHit[];
  /** 当前页之后是否还有命中（前端「加载更多」判据）。 */
  hasMore: boolean;
}

/**
 * 跨实体检索：media 主体 + 全部「平台×类型」镜像表。
 *
 * - q 先转义 LIKE 元字符再按字面匹配（不把用户的 `%`/`_` 当通配符）；
 * - 合并后按 updatedAt 倒序、同刻按 source/key 稳定排序，再按 offset+limit 切片；
 * - 每个来源至少取 offset+limit+1 条：窗口外的行不可能进入当前页，+1 用于 hasMore；
 * - 派生表 UNION 内层补 `key` 决胜，避免同刻行在 LIMIT 边界随机丢失；
 * - media 的 posterUrl 不再冒充 `url`（见 contracts 的字段语义注释）。
 */
export function search(
  db: SqliteDatabase,
  tables: readonly string[],
  q: string,
  limit: number,
  options: WarehouseSearchOptions = {},
): WarehouseSearchResult {
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const source = options.source ?? 'all';
  const like = `%${escapeLike(q)}%`;
  const hits: WarehouseSearchHit[] = [];
  const fetchLimit = offset + limit + 1;

  if (source !== 'record') {
    const mediaRows = db
      .prepare(
        `SELECT id, title, originalTitle, kind, status, rating, updatedAt, posterUrl
           FROM media
          WHERE title LIKE ? ESCAPE '\\'
             OR originalTitle LIKE ? ESCAPE '\\'
             OR comment LIKE ? ESCAPE '\\'
          ORDER BY updatedAt DESC, id ASC
          LIMIT ?`,
      )
      .all(like, like, like, fetchLimit) as Array<{
      id: string;
      title: string | null;
      originalTitle: string | null;
      kind: string;
      status: number;
      rating: number;
      updatedAt: string;
      posterUrl: string | null;
    }>;
    for (const row of mediaRows) {
      const title = row.title ?? row.originalTitle ?? row.id;
      hits.push({
        source: 'media',
        store: 'media',
        key: row.id,
        title,
        subtitle:
          row.originalTitle !== null && row.originalTitle !== title ? row.originalTitle : null,
        kind: row.kind,
        url: null,
        posterUrl: row.posterUrl,
        status: row.status,
        rating: row.rating,
        updatedAt: row.updatedAt,
      });
    }
  }

  const validTables = source === 'media' ? [] : tables.filter((table) => isTableName(table));
  if (validTables.length > 0) {
    const selects = validTables.map(
      (table) =>
        `SELECT '${table}' AS store, key, url, status, rating, comment, updatedAt` +
        ` FROM "${table}"` +
        ` WHERE key LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR comment LIKE ? ESCAPE '\\'`,
    );
    const params: string[] = [];
    for (let i = 0; i < validTables.length; i += 1) params.push(like, like, like);
    params.push(String(fetchLimit));
    const recordRows = db
      .prepare(
        `SELECT * FROM (${selects.join(' UNION ALL ')}) ORDER BY updatedAt DESC, key ASC LIMIT ?`,
      )
      .all(...params) as Array<{
      store: string;
      key: string;
      url: string;
      status: number;
      rating: number;
      comment: string | null;
      updatedAt: string;
    }>;
    for (const row of recordRows) {
      const comment = row.comment?.trim() ?? '';
      hits.push({
        source: 'record',
        store: row.store,
        key: row.key,
        title: comment !== '' ? comment : row.key,
        subtitle: row.key,
        kind: kindFromKey(row.key),
        url: row.url,
        posterUrl: null,
        status: row.status,
        rating: row.rating,
        updatedAt: row.updatedAt,
      });
    }
  }

  const merged = hits.sort((a, b) => {
    const byTime = b.updatedAt.localeCompare(a.updatedAt);
    if (byTime !== 0) return byTime;
    const bySource = a.source.localeCompare(b.source);
    if (bySource !== 0) return bySource;
    return a.key.localeCompare(b.key);
  });
  return {
    hits: merged.slice(offset, offset + limit),
    hasMore: merged.length > offset + limit,
  };
}
