/**
 * media 主体仓储（ADR-031 D1/D4，2026-10-16；schema v4，见 ./migrations）。
 *
 * 与 `./record-repository`（派生表，平台×类型一表）刻意保持两套并发语义：
 * - **本仓储 = CAS 乐观锁**（D4）：upsert 携带调用方读到的 `expectedVersion`，
 *   落库走 `UPDATE ... WHERE id = ? AND recordVersion = ?` 谓词；不匹配即
 *   `MediaVersionConflictError`（携带服务端当前版本，供上层呈现 409）。
 *   新建行要求 `expectedVersion === 0`（调用方误携版本 = 视为冲突）。
 * - **派生表仓储维持 last-write-wins**（版本 = 当前行 + 1，无版本谓词）——
 *   两套模型并存是已登记技术债（ADR-031 §3），勿互相「对齐」。
 *
 * link 原语（media_provider_link）：`(mediaId, platform)` 为主键；
 * `(platform, providerId)` 唯一——同一 provider 标识不得挂到两个主体上
 * （`ProviderLinkConflictError` 携带已占用主体的 id）。link 目标主体必须
 * 存在（无外键约束，仓储层显式把关——禁止孤儿关联）。
 */
import type { MediaEntitySnapshot } from '@umm/domain/media/media-entity';
import type { SqliteDatabase } from './open';
import { fromMediaRow, toMediaRow, type MediaRow } from './media-rows';

/**
 * CAS 冲突：服务端当前版本与调用方 expectedVersion 不匹配（或行不存在而
 * 调用方误携非零版本）。`currentVersion` = 服务端版本；行不存在时为 0。
 */
export class MediaVersionConflictError extends Error {
  readonly currentVersion: number;

  constructor(mediaId: string, expectedVersion: number, currentVersion: number) {
    super(
      `media CAS conflict (id=${mediaId}): expected version ${expectedVersion}, stored ${currentVersion}`,
    );
    this.name = 'MediaVersionConflictError';
    this.currentVersion = currentVersion;
  }
}

/** link 冲突：(platform, providerId) 已被另一主体占用。 */
export class ProviderLinkConflictError extends Error {
  readonly existingMediaId: string;

  constructor(platform: string, providerId: string, existingMediaId: string) {
    super(
      `provider link conflict (${platform}/${providerId}): already linked to media ${existingMediaId}`,
    );
    this.name = 'ProviderLinkConflictError';
    this.existingMediaId = existingMediaId;
  }
}

/** 同一 operationId 被复用到另一主体（客户端幂等键误用）。 */
export class MediaOperationConflictError extends Error {
  readonly operationId: string;
  readonly mediaId: string;

  constructor(operationId: string, mediaId: string) {
    super(`operationId ${operationId} already applied to media ${mediaId}`);
    this.name = 'MediaOperationConflictError';
    this.operationId = operationId;
    this.mediaId = mediaId;
  }
}

/** 幂等登记保留窗口（超过窗口的操作可安全清理；客户端重试通常远短于此）。 */
export const MEDIA_OPERATION_RETENTION_DAYS = 7;

/** 幂等写入记录。 */
export interface MediaOperationRecord {
  operationId: string;
  mediaId: string;
  recordVersion: number;
}

/** link 目标主体不存在（无外键约束，仓储层显式把关）。 */
export class MediaNotFoundError extends Error {
  constructor(mediaId: string) {
    super(`media not found: ${mediaId}`);
    this.name = 'MediaNotFoundError';
  }
}

/** media ↔ provider 标识关联行（列名即字段名）。 */
export interface MediaProviderLink {
  mediaId: string;
  platform: string;
  providerId: string;
  store: string | null;
  storeKey: string | null;
  updatedAt: string;
}

/** link 写入入参（updatedAt 调用方提供——DB 层不取系统时钟，保确定性）。 */
export interface MediaProviderLinkInput {
  mediaId: string;
  platform: string;
  providerId: string;
  store?: string;
  storeKey?: string;
  updatedAt: string;
}

/** 创建主体时同事务写入的 link（mediaId 由 media 快照决定）。 */
export type MediaCreateLinkInput = Omit<MediaProviderLinkInput, 'mediaId'>;

/** 列表查询（GET /api/media 的应用侧形状；coerce 在 HTTP 边界完成）。 */
export interface MediaListQuery {
  kind?: string;
  status?: number;
  /** 字串搜索（title/originalTitle LIKE；调用方已 coerce）。 */
  q?: string;
  /** 标注过滤（OR 语义；空数组 = 不过滤）。 */
  markIds?: readonly string[];
  /** 题材过滤（OR 语义；空数组 = 不过滤）。 */
  genres?: readonly string[];
  /** 评分下限（含）；0/缺席 = 不过滤。 */
  minRating?: number;
  /** provider 平台过滤（命中任一关联）。 */
  platform?: string;
  /** 精确年份（含）；缺席 = 不过滤。 */
  year?: number;
  /** 年代起点（含），筛选 [decade, decade+10)。 */
  decade?: number;
  sort?: 'updated' | 'title' | 'rating' | 'year';
  limit: number;
  offset: number;
}

/** 列表页（entries + 过滤后总行数）。 */
export interface MediaListPage {
  entries: MediaEntitySnapshot[];
  total: number;
}

const MEDIA_COLUMNS = `id, kind, title, originalTitle, year, summary, posterUrl, backdropUrl,
       genres, runtime, seasons, sources, origin, primaryPlatform, status, rating, comment,
       locked, lockedAt, schemaVersion, recordVersion, updatedAt`;

export class SqliteMediaRepository {
  private readonly db: SqliteDatabase;
  private readonly operationRetentionDays: number;

  constructor(db: SqliteDatabase, options: { operationRetentionDays?: number } = {}) {
    this.db = db;
    this.operationRetentionDays = options.operationRetentionDays ?? MEDIA_OPERATION_RETENTION_DAYS;
  }

  findById(id: string): MediaEntitySnapshot | null {
    const row = this.db.prepare(`SELECT ${MEDIA_COLUMNS} FROM media WHERE id = ?`).get(id) as
      | MediaRow
      | undefined;
    return row ? fromMediaRow(row) : null;
  }

  /**
   * CAS upsert（D4）。expectedVersion = 调用方读到的版本（新建传 0）。
   * 返回落库后的新版本（写入成功 = expectedVersion + 1）。
   */
  findOperation(operationId: string): MediaOperationRecord | null {
    const row = this.db
      .prepare(
        'SELECT operation_id, media_id, record_version FROM media_operation WHERE operation_id = ?',
      )
      .get(operationId) as
      | { operation_id: string; media_id: string; record_version: number }
      | undefined;
    return row
      ? { operationId: row.operation_id, mediaId: row.media_id, recordVersion: row.record_version }
      : null;
  }

  /** 清理超过保留窗口的幂等登记；返回删除行数。 */
  pruneOperations(cutoffIso: string): number {
    return this.db.prepare('DELETE FROM media_operation WHERE created_at < ?').run(cutoffIso)
      .changes;
  }

  /** 事务内写入主体（调用方负责事务边界）。 */
  private upsertInTransaction(
    snapshot: MediaEntitySnapshot,
    expectedVersion: number,
    operationId?: string,
  ): number {
    const current = this.db
      .prepare('SELECT recordVersion FROM media WHERE id = ?')
      .get(snapshot.id) as { recordVersion: number | null } | undefined;
    const storedVersion = current?.recordVersion ?? 0;
    if (storedVersion !== expectedVersion) {
      throw new MediaVersionConflictError(snapshot.id, expectedVersion, storedVersion);
    }
    const nextVersion = expectedVersion + 1;
    const row = toMediaRow(snapshot);
    const result = this.db
      .prepare(
        `INSERT INTO media
           (${MEDIA_COLUMNS})
         VALUES
           (@id, @kind, @title, @originalTitle, @year, @summary, @posterUrl, @backdropUrl,
            @genres, @runtime, @seasons, @sources, @origin, @primaryPlatform, @status, @rating, @comment,
            @locked, @lockedAt, @schemaVersion, @recordVersion, @updatedAt)
         ON CONFLICT(id) DO UPDATE SET
           kind = @kind, title = @title, originalTitle = @originalTitle, year = @year,
           summary = @summary, posterUrl = @posterUrl, backdropUrl = @backdropUrl,
           genres = @genres, runtime = @runtime, seasons = @seasons, sources = @sources, origin = @origin,
           primaryPlatform = @primaryPlatform, status = @status, rating = @rating,
           comment = @comment, locked = @locked, lockedAt = @lockedAt,
           schemaVersion = @schemaVersion,
           recordVersion = @recordVersion, updatedAt = @updatedAt
         WHERE media.recordVersion = @expectedVersion`,
      )
      .run({ ...row, recordVersion: nextVersion, expectedVersion });
    if (result.changes === 0) {
      throw new MediaVersionConflictError(snapshot.id, expectedVersion, storedVersion);
    }
    if (operationId !== undefined) {
      this.db
        .prepare(
          'INSERT INTO media_operation (operation_id, media_id, record_version, created_at) VALUES (?, ?, ?, ?)',
        )
        .run(operationId, snapshot.id, nextVersion, snapshot.updatedAt);
      const cutoff = new Date(
        Date.now() - this.operationRetentionDays * 24 * 60 * 60 * 1000,
      ).toISOString();
      this.pruneOperations(cutoff);
    }
    return nextVersion;
  }

  upsert(snapshot: MediaEntitySnapshot, expectedVersion: number, operationId?: string): number {
    return this.db.transaction(() =>
      this.upsertInTransaction(snapshot, expectedVersion, operationId),
    )();
  }

  /**
   * 创建主体 + provider links + 幂等登记：同一事务提交。
   * 任一 link 冲突/失败 → 整个创建回滚（不会留下「有主体无链接」）。
   */
  createWithLinks(
    snapshot: MediaEntitySnapshot,
    links: readonly MediaCreateLinkInput[],
    operationId?: string,
  ): number {
    return this.db.transaction(() => {
      const version = this.upsertInTransaction(snapshot, 0, operationId);
      for (const link of links) {
        this.linkInTransaction({ ...link, mediaId: snapshot.id });
      }
      return version;
    })();
  }

  /**
   * 建立/更新关联（(mediaId, platform) 幂等；providerId 可更正）。
   * (platform, providerId) 已被**另一**主体占用 → ProviderLinkConflictError。
   * 目标主体不存在 → MediaNotFoundError（无外键，仓储显式把关）。
   */
  private linkInTransaction(input: MediaProviderLinkInput): void {
    const media = this.db.prepare('SELECT 1 FROM media WHERE id = ?').get(input.mediaId);
    if (media === undefined) {
      throw new MediaNotFoundError(input.mediaId);
    }
    const occupied = this.db
      .prepare('SELECT mediaId FROM media_provider_link WHERE platform = ? AND providerId = ?')
      .get(input.platform, input.providerId) as { mediaId: string } | undefined;
    if (occupied !== undefined && occupied.mediaId !== input.mediaId) {
      throw new ProviderLinkConflictError(input.platform, input.providerId, occupied.mediaId);
    }
    this.db
      .prepare(
        `INSERT INTO media_provider_link
           (mediaId, platform, providerId, store, storeKey, updatedAt)
         VALUES
           (@mediaId, @platform, @providerId, @store, @storeKey, @updatedAt)
         ON CONFLICT(mediaId, platform) DO UPDATE SET
           providerId = @providerId, store = @store, storeKey = @storeKey, updatedAt = @updatedAt`,
      )
      .run({
        mediaId: input.mediaId,
        platform: input.platform,
        providerId: input.providerId,
        store: input.store ?? null,
        storeKey: input.storeKey ?? null,
        updatedAt: input.updatedAt,
      });
  }

  /**
   * 建立/更新关联（(mediaId, platform) 幂等；providerId 可更正）。
   * (platform, providerId) 已被**另一**主体占用 → ProviderLinkConflictError。
   * 目标主体不存在 → MediaNotFoundError（无外键，仓储显式把关）。
   */
  link(input: MediaProviderLinkInput): void {
    this.db.transaction(() => this.linkInTransaction(input))();
  }

  /** 删除关联；返回是否确有删除（按 (mediaId, platform) 寻址）。 */
  unlink(mediaId: string, platform: string): boolean {
    const result = this.db
      .prepare('DELETE FROM media_provider_link WHERE mediaId = ? AND platform = ?')
      .run(mediaId, platform);
    return result.changes > 0;
  }

  /**
   * CAS 删除主体 + 级联关联（ADR-123）。
   *
   * - 版本不匹配 → `MediaVersionConflictError`（携带服务端当前版本）；
   * - 行不存在 → 返回 false（路由层翻译 404）；
   * - 同一事务删除 mark_links / media_provider_link / media_operation / media，
   *   任一失败整体回滚，不留孤儿关联。
   */
  deleteById(id: string, expectedVersion: number): boolean {
    return this.db.transaction(() => {
      const current = this.db.prepare('SELECT recordVersion FROM media WHERE id = ?').get(id) as
        | { recordVersion: number | null }
        | undefined;
      if (current === undefined) return false;
      const storedVersion = current.recordVersion ?? 0;
      if (storedVersion !== expectedVersion) {
        throw new MediaVersionConflictError(id, expectedVersion, storedVersion);
      }
      this.db.prepare('DELETE FROM mark_links WHERE mediaId = ?').run(id);
      this.db.prepare('DELETE FROM media_provider_link WHERE mediaId = ?').run(id);
      this.db.prepare('DELETE FROM media_operation WHERE media_id = ?').run(id);
      const result = this.db
        .prepare('DELETE FROM media WHERE id = ? AND COALESCE(recordVersion, 0) = ?')
        .run(id, expectedVersion);
      return result.changes > 0;
    })();
  }

  /** 某主体的全部关联（按 platform 排序，稳定输出）。 */
  linksFor(mediaId: string): MediaProviderLink[] {
    return this.db
      .prepare(
        `SELECT mediaId, platform, providerId, store, storeKey, updatedAt
           FROM media_provider_link WHERE mediaId = ? ORDER BY platform`,
      )
      .all(mediaId) as MediaProviderLink[];
  }

  /**
   * 批量取多条主体的关联（列表页用）：一次 IN 查询替代逐条 linksFor，
   * 把「每页 200 条 × 1 次」压成 1 次（N+1 的主要来源之一）。
   */
  linksForMany(mediaIds: readonly string[]): Map<string, MediaProviderLink[]> {
    const byMedia = new Map<string, MediaProviderLink[]>();
    if (mediaIds.length === 0) return byMedia;
    const placeholders = mediaIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT mediaId, platform, providerId, store, storeKey, updatedAt
           FROM media_provider_link WHERE mediaId IN (${placeholders})
           ORDER BY mediaId, platform`,
      )
      .all(...mediaIds) as MediaProviderLink[];
    for (const row of rows) {
      const bucket = byMedia.get(row.mediaId);
      if (bucket === undefined) byMedia.set(row.mediaId, [row]);
      else bucket.push(row);
    }
    return byMedia;
  }

  /** 按 provider 标识反查关联（ingest 侧「已挂主体」探测；无则 null）。 */
  findLinkByProvider(platform: string, providerId: string): MediaProviderLink | null {
    const row = this.db
      .prepare(
        `SELECT mediaId, platform, providerId, store, storeKey, updatedAt
         FROM media_provider_link WHERE platform = ? AND providerId = ?`,
      )
      .get(platform, providerId) as MediaProviderLink | undefined;
    return row ?? null;
  }

  /**
   * 海报墙/列表查询（GET /api/media 的持久化原语）：单表 + 可选
   * kind/status/字串 q（title/originalTitle LIKE，元字符转义后按字面匹配）
   * + 排序（updated 默认 / title 字典序 NULL 沉底 / rating 降序）+ 分页；
   * total = 过滤后总行数（分页与统计用）。
   * 注意：title 排序为 SQLite 默认 BINARY 校序（UTF-8 字节序）——拼音/
   * 笔画排序需 ICU 或预存排序键，属后续波次议题（W-F）。
   */
  listMedia(query: MediaListQuery): MediaListPage {
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.kind !== undefined) {
      where.push('kind = ?');
      params.push(query.kind);
    }
    if (query.status !== undefined) {
      where.push('status = ?');
      params.push(query.status);
    }
    if (query.year !== undefined) {
      where.push('year = ?');
      params.push(query.year);
    }
    if (query.decade !== undefined) {
      where.push('year >= ? AND year < ?');
      params.push(query.decade, query.decade + 10);
    }
    if (query.q !== undefined && query.q !== '') {
      const escaped = query.q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      where.push("(title LIKE ? ESCAPE '\\' OR originalTitle LIKE ? ESCAPE '\\')");
      params.push(`%${escaped}%`, `%${escaped}%`);
    }
    if (query.markIds !== undefined && query.markIds.length > 0) {
      // OR 语义（命中任一标注）：与旧的客户端 `marks.some(...)` 一致。
      const placeholders = query.markIds.map(() => '?').join(', ');
      where.push(
        `EXISTS (SELECT 1 FROM mark_links l WHERE l.mediaId = media.id AND l.markId IN (${placeholders}))`,
      );
      params.push(...query.markIds);
    }
    if (query.genres !== undefined && query.genres.length > 0) {
      // genres 是 JSON 数组列：用 json_each 展开后按值匹配（OR 语义）。
      const placeholders = query.genres.map(() => '?').join(', ');
      where.push(
        `EXISTS (SELECT 1 FROM json_each(media.genres) g WHERE g.value IN (${placeholders}))`,
      );
      params.push(...query.genres);
    }
    if (query.minRating !== undefined && query.minRating > 0) {
      where.push('rating >= ?');
      params.push(query.minRating);
    }
    if (query.platform !== undefined) {
      where.push(
        'EXISTS (SELECT 1 FROM media_provider_link filter_link WHERE filter_link.mediaId = media.id AND filter_link.platform = ?)',
      );
      params.push(query.platform);
    }
    const clause = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
    const order =
      query.sort === 'title'
        ? 'title IS NULL, title ASC, id ASC'
        : query.sort === 'rating'
          ? 'rating DESC, updatedAt DESC, id ASC'
          : query.sort === 'year'
            ? 'year IS NULL, year DESC, id ASC'
            : 'updatedAt DESC, id ASC';
    /**
     * 每种排序都以 **id（唯一）** 收尾：
     * LIKE/链接/同分钟写入会让 updatedAt、title、rating 大量相等；
     * 没有唯一 tiebreaker 时 SQLite 的行序在同分记录间是未定义的，
     * LIMIT/OFFSET 分页会**重复或漏掉**记录（加载更多/翻页实测可复现）。
     */
    const total = (
      this.db.prepare(`SELECT COUNT(*) AS n FROM media${clause}`).get(...params) as { n: number }
    ).n;
    const rows = this.db
      .prepare(`SELECT ${MEDIA_COLUMNS} FROM media${clause} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, query.limit, query.offset) as MediaRow[];
    return { entries: rows.map(fromMediaRow), total };
  }

  /** 筛选面板 facets：按 kind 收窄的题材/年份计数（ADR-127）。 */
  facets(kind?: string): {
    genres: Array<{ genre: string; count: number }>;
    years: Array<{ year: number; count: number }>;
    platforms: Array<{ platform: string; count: number }>;
  } {
    const kindClause = kind === undefined ? '' : 'AND media.kind = ?';
    const kindArgs = kind === undefined ? [] : [kind];
    const genres = this.db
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
            ${kindClause}
          GROUP BY je.value
          ORDER BY count DESC, genre ASC`,
      )
      .all(...kindArgs) as Array<{ genre: string; count: number }>;
    const years = this.db
      .prepare(
        `SELECT year, COUNT(*) AS count
           FROM media
          WHERE year IS NOT NULL
            ${kind === undefined ? '' : 'AND kind = ?'}
          GROUP BY year
          ORDER BY year DESC`,
      )
      .all(...kindArgs) as Array<{ year: number; count: number }>;
    const platforms = this.db
      .prepare(
        `SELECT platform, COUNT(DISTINCT mediaId) AS count
           FROM media_provider_link
          WHERE mediaId IN (SELECT id FROM media${kind === undefined ? '' : ' WHERE kind = ?'})
          GROUP BY platform
          ORDER BY count DESC, platform ASC`,
      )
      .all(...kindArgs) as Array<{ platform: string; count: number }>;
    return {
      genres: genres.map((row) => ({ genre: row.genre, count: Number(row.count) })),
      years: years.map((row) => ({ year: Number(row.year), count: Number(row.count) })),
      platforms: platforms.map((row) => ({ platform: row.platform, count: Number(row.count) })),
    };
  }
}
