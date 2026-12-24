/**
 * media 应用操作层（ADR-031 D6；plan §11.2 管线的 application op 段）。
 *
 * 分工：HTTP 边界（routes）只做契约校验（zod）与状态码翻译；本层做业务编排——
 * 手工创建/编辑（manual stamps）、采集合并（conflict merge + CAS 重试）、
 * 链接维护。领域纯函数（MediaEntity / mergeMediaEntity）不含 IO；持久化经
 * `@umm/database` 的 SqliteMediaRepository 原语（CAS upsert / link）。
 *
 * provenance 接线（D4/D7）：
 * - 手工路径（createMedia/updateMedia）：触碰字段全部登记 manual 来源
 *   （`manualSource`）——采集侧永不覆盖；
 * - 采集路径（ingestCollected）：字段来源 = 采集线 origin，按 D4 规则表
 *   与现值决胜（manual ⊕ collected → manual 胜；同类 → at 晚者胜）；
 * - 行级保护：`locked = true`（D7）或 `origin = 'manual'`（D1：手工创建行）
 *   的主体，采集跳过**字段**写入（链接仍可维护）。
 *
 * 时间戳一律由调用方显式提供（`at`）——编排层不取系统时钟，保确定性。
 */
import { MediaEntity, type MediaMetadataPatch } from '@umm/domain/media/media-entity';
import type { MediaEntitySnapshot } from '@umm/domain/media/media-entity';
import type { MarkDefSnapshot } from '@umm/domain/marks/mark-def';
import { mergeMediaEntity } from '@umm/domain/media/media-merge';
import type { MediaMergeField } from '@umm/domain/media/media-merge';
import { manualSource } from '@umm/domain/record/metadata-sources';
import type { MetadataSource, MetadataSources } from '@umm/domain/record/metadata-sources';
import type { MediaTypeId } from '@umm/domain/platform/media-type';
import type { MediaSeason } from '@umm/domain/media/media-season';
import {
  MediaNotFoundError,
  MediaOperationConflictError,
  MediaVersionConflictError,
  ProviderLinkConflictError,
  SqliteMediaRepository,
  type MediaListQuery,
  type MediaProviderLink,
  type MediaProviderLinkInput,
} from '@umm/database/media-repository';
import type { SqliteMarkRepository } from '@umm/database/marks-repository';
import { typeFromKey } from '@umm/database/store-tables';

/** 采集合并的字段面（mediaFieldsSchema 同口径：仅元数据，不含追踪字段）。 */
const INGEST_FIELDS: readonly MediaMergeField[] = [
  'title',
  'originalTitle',
  'year',
  'summary',
  'posterUrl',
  'backdropUrl',
  'genres',
  'runtime',
  'seasons',
];

/** CAS 重试上限（采集线并发抢写：重读 → 重合并 → 重写；耗尽即跳过计账）。 */
const INGEST_CAS_RETRIES = 3;

/** 手工创建入参（POST /api/media 的应用侧形状；形状校验在 HTTP 边界）。 */
export interface MediaCreateInput {
  kind: MediaTypeId;
  /** 客户端幂等键；同键重放返回已创建主体。 */
  operationId?: string;
  title?: string;
  originalTitle?: string;
  year?: number;
  summary?: string;
  posterUrl?: string;
  backdropUrl?: string;
  genres?: readonly string[];
  runtime?: number;
  seasons?: readonly MediaSeason[];
  status?: number;
  rating?: number;
  comment?: string;
  /** 创建时顺带建立的关联（mediaId/updatedAt 由本层补全）。 */
  links?: readonly MediaLinkSeed[];
}

/** 创建入参的关联种子（mediaId 落库后生成、updatedAt 取 `at`）。 */
export interface MediaLinkSeed {
  platform: string;
  providerId: string;
  store?: string;
  storeKey?: string;
}

/** 手工编辑入参（PATCH /api/media/{id}；键缺席/undefined = 不动，null = 清空）。 */
export interface MediaUpdateInput {
  /** CAS 预期版本（调用方读到的值；不匹配 → MediaVersionConflictError → 409）。 */
  expectedVersion: number;
  /** 客户端幂等键；同键重放返回当前主体，不重复推进版本。 */
  operationId?: string;
  title?: string | null;
  originalTitle?: string | null;
  year?: number | null;
  summary?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  genres?: readonly string[] | null;
  runtime?: number | null;
  seasons?: readonly MediaSeason[] | null;
  status?: number;
  rating?: number;
  comment?: string | null;
  /** 行级冻结锁（D7）；undefined = 不改锁定态。 */
  locked?: boolean;
}

/** 采集批项（POST /api/ingest/media 的应用侧形状）。 */
export interface MediaIngestEntryInput {
  link: {
    platform: string;
    providerId: string;
    store?: string;
    storeKey?: string;
  };
  fields: {
    title?: string;
    originalTitle?: string;
    year?: number;
    summary?: string;
    posterUrl?: string;
    backdropUrl?: string;
    genres?: readonly string[];
    runtime?: number;
    seasons?: readonly MediaSeason[];
  };
  /** 采集时间戳（ISO-8601）；参与「采集间新盖旧」判定。 */
  updatedAt: string;
}

/**
 * 采集条目被跳过的原因（X154 补齐）。
 *
 * 只有总数时调用方无法区分**该怎么办**：
 * - `no-kind`：link 无法派生 kind（通常是缺 `storeKey`）——**数据要修**，重试无用；
 * - `dangling-link`：link 指向的主体已不存在（脏数据）——需人工排查；
 * - `cas-exhausted`：并发抢写重试耗尽——**可重试**。
 *
 * 三者都记在 `skipped` 里，但处置动作完全不同，所以单独聚合暴露。
 */
export const MEDIA_INGEST_SKIP_REASONS = ['no-kind', 'dangling-link', 'cas-exhausted'] as const;
export type MediaIngestSkipReason = (typeof MEDIA_INGEST_SKIP_REASONS)[number];

export interface MediaIngestResult {
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  /** 按原因聚合的跳过数（只在有跳过时出现，值为 0 的原因不列）。 */
  skippedReasons?: Partial<Record<MediaIngestSkipReason, number>>;
}

export interface MediaWithLinks {
  media: MediaEntitySnapshot;
  links: MediaProviderLink[];
  /** marks 标注（按名称序；ADR-032 D3——打标不受行锁限制）。 */
  marks: MarkDefSnapshot[];
}

export interface MediaListPage {
  entries: MediaWithLinks[];
  total: number;
}

/** `exportLibraryBackup` 的返回形状（HTTP 层映射为 `MediaBackupResponse`）。 */
export interface MediaBackupData {
  formatVersion: 1;
  exportedAt: string;
  marks: MarkDefSnapshot[];
  media: Array<{
    media: MediaEntitySnapshot;
    links: MediaProviderLink[];
    markIds: string[];
  }>;
}

/** 来源登记盖章：把给定字段集标记为指定来源（manual 恒带 manual: true）。 */
function stampFields(
  sources: MetadataSources | undefined,
  fields: readonly string[],
  source: string,
  at: string,
): MetadataSources {
  const out: Record<string, MetadataSource> = { ...(sources ?? {}) };
  for (const field of fields) {
    out[field] = source === 'manual' ? manualSource(at) : { source, at };
  }
  return out;
}

/** 采集 fields → 合并字段面（只取出现的键；genres 拷贝防共享入参数组）。 */
function ingestFieldsOf(
  fields: MediaIngestEntryInput['fields'],
): Partial<Pick<MediaEntitySnapshot, MediaMergeField>> {
  const out: Partial<Pick<MediaEntitySnapshot, MediaMergeField>> = {};
  if (fields.title !== undefined) out.title = fields.title;
  if (fields.originalTitle !== undefined) out.originalTitle = fields.originalTitle;
  if (fields.year !== undefined) out.year = fields.year;
  if (fields.summary !== undefined) out.summary = fields.summary;
  if (fields.posterUrl !== undefined) out.posterUrl = fields.posterUrl;
  if (fields.backdropUrl !== undefined) out.backdropUrl = fields.backdropUrl;
  if (fields.genres !== undefined) out.genres = [...fields.genres];
  if (fields.runtime !== undefined) out.runtime = fields.runtime;
  if (fields.seasons !== undefined) {
    out.seasons = fields.seasons.map((season) => ({
      ...season,
      ...(season.episodes ? { episodes: season.episodes.map((episode) => ({ ...episode })) } : {}),
    }));
  }
  return out;
}

/** kind 派生：storeKey 的 type 前缀（`movie::1292052` → movie）；不可派生返回 null。 */
function kindFromLink(link: MediaIngestEntryInput['link']): MediaTypeId | null {
  if (!link.storeKey) return null;
  const type = typeFromKey(link.storeKey);
  return type === 'movie' || type === 'tv' || type === 'music' || type === 'book' || type === 'game'
    ? type
    : null;
}

export class MediaApplicationService {
  private readonly media: SqliteMediaRepository;
  private readonly marks: SqliteMarkRepository;

  constructor(media: SqliteMediaRepository, marks: SqliteMarkRepository) {
    this.media = media;
    this.marks = marks;
  }

  // ---- 读 ----

  findMediaWithLinks(id: string): MediaWithLinks | null {
    const media = this.media.findById(id);
    if (!media) return null;
    return { media, links: this.media.linksFor(id), marks: this.marks.marksFor(id) };
  }

  /**
   * 海报墙/列表：单表查询 + **批量**挂链接与标注。
   * 曾逐条 linksFor/marksFor：每页 200 条 → 1 + 400 次 SQL 往返（N+1）。
   * 现在固定 3 次（主体 / 链接 / 标注各一次 IN 查询）。
   */
  listMediaWithLinks(query: MediaListQuery): MediaListPage {
    const page = this.media.listMedia(query);
    const ids = page.entries.map((media) => media.id);
    const linksByMedia = this.media.linksForMany(ids);
    const marksByMedia = this.marks.marksForMany(ids);
    return {
      entries: page.entries.map((media) => ({
        media,
        links: linksByMedia.get(media.id) ?? [],
        marks: marksByMedia.get(media.id) ?? [],
      })),
      total: page.total,
    };
  }

  /** 筛选面板 facets（ADR-127）：题材/年份计数，按 kind 收窄。 */
  getMediaFacets(kind?: MediaTypeId): {
    genres: Array<{ genre: string; count: number }>;
    years: Array<{ year: number; count: number }>;
  } {
    return this.media.facets(kind);
  }

  /**
   * 媒体库备份快照（ADR-125）：分页取全量主体 + links + markIds，marks 取全部定义。
   * 固定页大小循环，避免一次 SQL 拉全表；`total` 在同一请求内不变化（本地单写者）。
   */
  exportLibraryBackup(at: string): MediaBackupData {
    const pageSize = 200;
    const entries: MediaWithLinks[] = [];
    let offset = 0;
    for (;;) {
      const page = this.listMediaWithLinks({ limit: pageSize, offset, sort: 'updated' });
      entries.push(...page.entries);
      if (page.entries.length === 0 || entries.length >= page.total) break;
      offset += page.entries.length;
    }
    return {
      formatVersion: 1,
      exportedAt: at,
      marks: this.marks.listMarksWithUsage().map((item) => item.mark),
      media: entries.map(({ media, links, marks }) => ({
        media,
        links,
        markIds: marks.map((mark) => mark.id),
      })),
    };
  }

  // ---- 写（手工路径；触碰字段全部登记 manual） ----

  /**
   * 手工创建主体。携带字段登记 manual 来源（采集永不覆盖）；links 先做占用
   * 预检后落库（回环单写者下预检与落库间的竞态可忽略）。
   */
  findMediaOperation(operationId: string): { mediaId: string; recordVersion: number } | null {
    return this.media.findOperation(operationId);
  }

  createMedia(input: MediaCreateInput, at: string): MediaEntitySnapshot {
    if (input.operationId !== undefined) {
      const applied = this.media.findOperation(input.operationId);
      if (applied) {
        const current = this.media.findById(applied.mediaId);
        if (current) return current;
      }
    }
    for (const link of input.links ?? []) {
      const occupied = this.media.findLinkByProvider(link.platform, link.providerId);
      if (occupied) {
        throw new ProviderLinkConflictError(link.platform, link.providerId, occupied.mediaId);
      }
    }
    const entity = MediaEntity.fresh({
      kind: input.kind,
      title: input.title,
      originalTitle: input.originalTitle,
      year: input.year,
      summary: input.summary,
      posterUrl: input.posterUrl,
      backdropUrl: input.backdropUrl,
      genres: input.genres,
      runtime: input.runtime,
      seasons: input.seasons,
      status: input.status,
      rating: input.rating,
      comment: input.comment,
      origin: 'manual',
      updatedAt: at,
    });
    const snapshot = entity.toSnapshot();
    // touched 按**入参**判定（快照的 genres 恒为 []，不能当出现信号）。
    const touched = INGEST_FIELDS.filter((key) => input[key] !== undefined);
    if (input.status !== undefined) touched.push('status');
    if (input.rating !== undefined) touched.push('rating');
    if (input.comment !== undefined) touched.push('comment');
    snapshot.sources = stampFields(snapshot.sources, touched, 'manual', at);
    let version: number;
    try {
      version = this.media.createWithLinks(
        snapshot,
        (input.links ?? []).map((link) => ({ ...link, updatedAt: at })),
        input.operationId,
      );
    } catch (err) {
      if (input.operationId !== undefined) {
        const applied = this.media.findOperation(input.operationId);
        const current = applied ? this.media.findById(applied.mediaId) : null;
        if (current) return current;
      }
      throw err;
    }
    const persisted: MediaEntitySnapshot = { ...snapshot, recordVersion: version };
    return persisted;
  }

  /**
   * 手工编辑（CAS）。expectedVersion 不匹配抛 MediaVersionConflictError
   * （路由层译 409，响应体带服务端现值）。触碰字段（含清空）登记 manual。
   */
  updateMedia(id: string, input: MediaUpdateInput, at: string): MediaEntitySnapshot {
    if (input.operationId !== undefined) {
      const applied = this.media.findOperation(input.operationId);
      if (applied) {
        if (applied.mediaId !== id) {
          throw new MediaOperationConflictError(input.operationId, applied.mediaId);
        }
        const current = this.media.findById(id);
        if (!current) throw new MediaNotFoundError(id);
        return current;
      }
    }
    const current = this.media.findById(id);
    if (!current) throw new MediaNotFoundError(id);
    let entity = MediaEntity.fromSnapshot(current);
    const touched: string[] = [];

    const metaPatch: MediaMetadataPatch = {};
    let metaTouched = false;
    if (input.title !== undefined) {
      metaPatch.title = input.title;
      metaTouched = true;
    }
    if (input.originalTitle !== undefined) {
      metaPatch.originalTitle = input.originalTitle;
      metaTouched = true;
    }
    if (input.year !== undefined) {
      metaPatch.year = input.year;
      metaTouched = true;
    }
    if (input.summary !== undefined) {
      metaPatch.summary = input.summary;
      metaTouched = true;
    }
    if (input.posterUrl !== undefined) {
      metaPatch.posterUrl = input.posterUrl;
      metaTouched = true;
    }
    if (input.backdropUrl !== undefined) {
      metaPatch.backdropUrl = input.backdropUrl;
      metaTouched = true;
    }
    if (input.genres !== undefined) {
      metaPatch.genres = input.genres;
      metaTouched = true;
    }
    if (input.runtime !== undefined) {
      metaPatch.runtime = input.runtime;
      metaTouched = true;
    }
    if (input.seasons !== undefined) {
      metaPatch.seasons = input.seasons;
      metaTouched = true;
    }
    if (metaTouched) {
      entity = entity.withMetadata(metaPatch, at);
      touched.push(...INGEST_FIELDS.filter((key) => key in metaPatch));
    }
    if (input.status !== undefined) {
      entity = entity.withStatus(input.status, at);
      touched.push('status');
    }
    if (input.rating !== undefined) {
      entity = entity.updateRating(input.rating, at);
      touched.push('rating');
    }
    if (input.comment !== undefined) {
      entity = entity.withComment(input.comment ?? undefined, at);
      touched.push('comment');
    }
    if (input.locked !== undefined) {
      // 锁定态是结构性字段（D7）：不记 sources，只翻转值。
      entity = entity.withLocked(input.locked, at);
    }

    const snapshot = entity.toSnapshot();
    if (touched.length > 0) {
      snapshot.sources = stampFields(snapshot.sources, touched, 'manual', at);
    }
    let version: number;
    try {
      version = this.media.upsert(snapshot, input.expectedVersion, input.operationId);
    } catch (err) {
      // 并发同 operationId：另一个请求先落库并登记，按幂等返回当前值。
      if (input.operationId !== undefined) {
        const applied = this.media.findOperation(input.operationId);
        if (applied) {
          if (applied.mediaId !== id) {
            throw new MediaOperationConflictError(input.operationId, applied.mediaId);
          }
          const latest = this.media.findById(id);
          if (latest) return latest;
        }
      }
      throw err;
    }
    return { ...snapshot, recordVersion: version };
  }

  // ---- 写（采集路径；D4 决胜 + D7 行级豁免） ----

  /**
   * 采集合并批。逐项：link 已解析 ⇒ 与现值按 D4 决胜合并（CAS 重试）；
   * 否则新建主体（kind 自 storeKey 的 type 前缀派生，不可派生即跳过）。
   * locked 行 / 手工创建行（origin='manual'）跳过字段写入（计数 unchanged）。
   */
  ingestCollected(origin: string, entries: readonly MediaIngestEntryInput[]): MediaIngestResult {
    const result: MediaIngestResult = { created: 0, updated: 0, unchanged: 0, skipped: 0 };
    const reasons = new Map<MediaIngestSkipReason, number>();
    for (const entry of entries) {
      const outcome = this.ingestOne(origin, entry);
      if (outcome === 'created' || outcome === 'updated' || outcome === 'unchanged') {
        result[outcome] += 1;
        continue;
      }
      result.skipped += 1;
      reasons.set(outcome, (reasons.get(outcome) ?? 0) + 1);
    }
    if (reasons.size > 0) {
      result.skippedReasons = Object.fromEntries(reasons) as Partial<
        Record<MediaIngestSkipReason, number>
      >;
    }
    return result;
  }

  private ingestOne(
    origin: string,
    entry: MediaIngestEntryInput,
  ): 'created' | 'updated' | 'unchanged' | MediaIngestSkipReason {
    const existing = this.media.findLinkByProvider(entry.link.platform, entry.link.providerId);
    if (existing) {
      return this.mergeIntoExisting(origin, existing.mediaId, entry);
    }
    const kind = kindFromLink(entry.link);
    if (!kind) return 'no-kind'; // 无既存主体且 kind 不可派生（多半缺 storeKey）
    const fresh = MediaEntity.fresh({ kind, origin, updatedAt: entry.updatedAt });
    const merged = mergeMediaEntity(fresh, {
      fields: ingestFieldsOf(entry.fields),
      source: origin,
      at: entry.updatedAt,
    });
    // 主体 + link 单事务写入：冲突/崩溃不会留下无链接主体。
    this.media.createWithLinks(merged.toSnapshot(), [
      {
        platform: entry.link.platform,
        providerId: entry.link.providerId,
        store: entry.link.store,
        storeKey: entry.link.storeKey,
        updatedAt: entry.updatedAt,
      },
    ]);
    return 'created';
  }

  private mergeIntoExisting(
    origin: string,
    mediaId: string,
    entry: MediaIngestEntryInput,
  ): 'updated' | 'unchanged' | 'dangling-link' | 'cas-exhausted' {
    for (let attempt = 0; attempt < INGEST_CAS_RETRIES; attempt += 1) {
      const current = this.media.findById(mediaId);
      if (!current) return 'dangling-link'; // 悬挂 link（主体已不存在）——脏数据
      const entity = MediaEntity.fromSnapshot(current);
      // D7 行锁 / D1 手工创建行：字段冻结（链接维护不受限——本路径不改链接）。
      if (entity.locked || entity.origin === 'manual') return 'unchanged';
      const merged = mergeMediaEntity(entity, {
        fields: ingestFieldsOf(entry.fields),
        source: origin,
        at: entry.updatedAt,
      });
      if (merged === entity) return 'unchanged'; // 无换手（值未变）
      try {
        this.media.upsert(merged.toSnapshot(), current.recordVersion ?? 0);
        return 'updated';
      } catch (err) {
        if (err instanceof MediaVersionConflictError) continue; // 并发抢写——重读重合并
        throw err;
      }
    }
    return 'cas-exhausted'; // 重试耗尽（并发抢写，可重试）
  }

  // ---- 写（链接维护） ----

  linkMedia(input: MediaProviderLinkInput): void {
    this.media.link(input);
  }

  /** CAS 删除主体（级联关联由仓储同事务完成）；不存在返回 false。 */
  deleteMedia(id: string, expectedVersion: number): boolean {
    return this.media.deleteById(id, expectedVersion);
  }

  unlinkMedia(mediaId: string, platform: string): boolean {
    return this.media.unlink(mediaId, platform);
  }
}
