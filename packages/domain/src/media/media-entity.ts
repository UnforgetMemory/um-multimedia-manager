/**
 * MediaEntity —— 内容主体聚合根（ADR-031 D1/D3，2026-10-16）。
 *
 * 定位（与 StoreRecord 的分工）：StoreRecord 是**平台侧一行**（`<provider>_<type>`
 * 派生表，每平台一条）；MediaEntity 是**跨平台聚合后的主体**（media 表，一部电影
 * 在豆瓣/IMDb/TMDB 的三行经 `media_provider_link` 归拢到一个主体）。主体持：
 * - 元数据（title/poster/year/…，D2：不往派生表重复加列）；
 * - 主体级用户追踪字段（status/rating/comment，D3：media 持权威，派生表持镜像）；
 * - provenance（sources 字段级登记 + origin 行级来源，D4/D7）。
 *
 * 纪律（对齐 StoreRecord）：不可变——所有变更方法返回新实例；序列化经
 * `toSnapshot()`/`fromSnapshot()`（plain 形状，与 `@umm/database` 的 media-rows
 * 及 `@umm/contracts` 的线形同构，一个事实一个来源）。时间戳一律由调用方显式
 * 提供（`at` 参数）——领域层不取系统时钟，保确定性与可测性。
 *
 * 链接（media_provider_link）**不在本聚合内**：关联是独立持久化面（仓储原语），
 * 聚合只持主体自身字段。
 */
import { MediaId } from '../identity/media-id';
import { MediaType, type MediaTypeId } from '../platform/media-type';
import type { MediaSeason } from './media-season';
import { Platform } from '../platform/platform';
import { Rating } from '../record/rating';
import { Status } from '../record/status';
import type { MetadataSources } from '../record/metadata-sources';

/** 主体元数据补丁（W-G 手工编辑面）：键缺席 = 不改动；`null` = 显式清空。 */
export interface MediaMetadataPatch {
  title?: string | null;
  originalTitle?: string | null;
  year?: number | null;
  summary?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  genres?: readonly string[] | null;
  runtime?: number | null;
  /** 剧集季结构（number=0 特别篇）；null = 清空。 */
  seasons?: readonly MediaSeason[] | null;
}

/** MediaEntity 的序列化形状（plain；列投影与 media 表一一对应）。 */
export interface MediaEntitySnapshot {
  id: string;
  /** MediaTypeId（movie/tv/music/book/game/product）；主体身份字段，创建后不可改。 */
  kind: MediaTypeId;
  title?: string;
  originalTitle?: string;
  year?: number;
  summary?: string;
  posterUrl?: string;
  backdropUrl?: string;
  /** 恒为数组（空 = 未设置）；存储层落 JSON TEXT。 */
  genres: string[];
  runtime?: number;
  /** 剧集季结构（number=0 特别篇）；缺席 = 未设置。 */
  seasons?: MediaSeason[];
  status: number;
  rating: number;
  comment?: string;
  /** 行级冻结锁（D7）：true = 采集 ingest 跳过字段写入（链接仍可追加）。 */
  locked: boolean;
  lockedAt?: string;
  primaryPlatform?: string;
  sources?: MetadataSources;
  /** 行级来源标记：'manual' = 用户编辑创建/改写（禁被采集覆盖）；平台 id = 采集。 */
  origin?: string;
  schemaVersion?: number;
  /** 读侧字段：仓储 CAS 独占推进（调用方携带值不参与）。 */
  recordVersion?: number;
  updatedAt: string;
}

/** 构造参数（值对象或 plain 均可，归一在构造函数——同 StoreRecordParams 立场）。 */
export interface MediaEntityParams {
  id: MediaId | string;
  kind: MediaType | MediaTypeId;
  title?: string;
  originalTitle?: string;
  year?: number;
  summary?: string;
  posterUrl?: string;
  backdropUrl?: string;
  genres?: readonly string[];
  runtime?: number;
  seasons?: readonly MediaSeason[];
  status?: Status | number;
  rating?: Rating | number;
  comment?: string;
  locked?: boolean;
  lockedAt?: string;
  primaryPlatform?: Platform | string;
  sources?: MetadataSources;
  origin?: string;
  schemaVersion?: number;
  recordVersion?: number;
  updatedAt?: string;
}

export class MediaEntity {
  readonly id: MediaId;
  readonly kind: MediaType;
  readonly title: string | undefined;
  readonly originalTitle: string | undefined;
  readonly year: number | undefined;
  readonly summary: string | undefined;
  readonly posterUrl: string | undefined;
  readonly backdropUrl: string | undefined;
  readonly genres: readonly string[];
  readonly runtime: number | undefined;
  readonly seasons: readonly MediaSeason[];
  readonly status: Status;
  readonly rating: Rating;
  readonly comment: string | undefined;
  /** 行级冻结锁（D7）。 */
  readonly locked: boolean;
  readonly lockedAt: string | undefined;
  readonly primaryPlatform: Platform | undefined;
  readonly sources: MetadataSources | undefined;
  readonly origin: string | undefined;
  readonly schemaVersion: number | undefined;
  readonly recordVersion: number | undefined;
  readonly updatedAt: string;

  constructor(params: MediaEntityParams) {
    this.id =
      params.id instanceof MediaId
        ? params.id
        : (MediaId.fromString(params.id) ?? invalidId(params.id));
    this.kind =
      params.kind instanceof MediaType
        ? params.kind
        : (MediaType.fromString(params.kind) ?? invalidKind(params.kind));
    this.title = params.title;
    this.originalTitle = params.originalTitle;
    this.year = params.year;
    this.summary = params.summary;
    this.posterUrl = params.posterUrl;
    this.backdropUrl = params.backdropUrl;
    this.genres = Object.freeze([...(params.genres ?? [])]) as readonly string[];
    this.runtime = params.runtime;
    this.seasons = Object.freeze(
      (params.seasons ?? []).map((season) => Object.freeze({ ...season })),
    ) as readonly MediaSeason[];
    this.status =
      params.status instanceof Status
        ? params.status
        : (Status.fromCode(params.status ?? 0) ?? Status.NONE);
    this.rating =
      params.rating instanceof Rating
        ? params.rating
        : (Rating.fromNumber(params.rating ?? 0) ?? Rating.UNRATED);
    this.comment = params.comment;
    this.locked = params.locked ?? false;
    this.lockedAt = params.lockedAt;
    this.primaryPlatform =
      params.primaryPlatform instanceof Platform
        ? params.primaryPlatform
        : params.primaryPlatform
          ? (Platform.fromString(params.primaryPlatform) ?? undefined)
          : undefined;
    this.sources = params.sources ? Object.freeze({ ...params.sources }) : undefined;
    this.origin = params.origin;
    this.schemaVersion = params.schemaVersion;
    this.recordVersion = params.recordVersion;
    this.updatedAt = params.updatedAt ?? new Date().toISOString();
    Object.freeze(this);
  }

  // ---- Factories ----

  /** 新建主体（生成 MediaId；kind 必填）。 */
  static fresh(params: Omit<MediaEntityParams, 'id'> & { id?: never }): MediaEntity {
    return new MediaEntity({ ...params, id: MediaId.generate() });
  }

  /**
   * 从持久化快照还原。容错口径同 StoreRecord：status/rating 越界回落
   * （NONE/UNRATED）、platform 无法解析回落 undefined；**kind 非法则抛错**
   * （身份字段无默认值可言——DB NOT NULL，写侧必经校验，读到非法值 = 数据损坏，
   * 禁止静默容忍）。
   */
  static fromSnapshot(snapshot: MediaEntitySnapshot): MediaEntity {
    return new MediaEntity({
      id: snapshot.id,
      kind: snapshot.kind,
      title: snapshot.title,
      originalTitle: snapshot.originalTitle,
      year: snapshot.year,
      summary: snapshot.summary,
      posterUrl: snapshot.posterUrl,
      backdropUrl: snapshot.backdropUrl,
      genres: snapshot.genres,
      runtime: snapshot.runtime,
      seasons: snapshot.seasons,
      status: snapshot.status,
      rating: snapshot.rating,
      comment: snapshot.comment,
      locked: snapshot.locked,
      lockedAt: snapshot.lockedAt,
      primaryPlatform: snapshot.primaryPlatform,
      sources: snapshot.sources,
      origin: snapshot.origin,
      schemaVersion: snapshot.schemaVersion,
      recordVersion: snapshot.recordVersion,
      updatedAt: snapshot.updatedAt,
    });
  }

  // ---- Transitions（全部返回新实例；at = 调用方提供的时间戳） ----

  /** 元数据补丁（手工编辑面）：缺席键不动，`null` 清空。 */
  withMetadata(patch: MediaMetadataPatch, at: string): MediaEntity {
    const next = applyMetadataPatch(this.toSnapshot(), patch);
    return new MediaEntity({ ...next, updatedAt: at });
  }

  /** 主体级状态（D3 权威值）。 */
  withStatus(status: Status | number, at: string): MediaEntity {
    const next = status instanceof Status ? status : (Status.fromCode(status) ?? Status.NONE);
    if (next.equals(this.status)) return this;
    return new MediaEntity({ ...this.toSnapshot(), status: next, updatedAt: at });
  }

  /** 主体级评分（0-10 整数）。 */
  updateRating(value: number | Rating, at: string): MediaEntity {
    const next = value instanceof Rating ? value : Rating.fromNumber(value);
    if (!next) throw new RangeError(`Invalid rating: ${value}`);
    if (next.equals(this.rating)) return this;
    return new MediaEntity({ ...this.toSnapshot(), rating: next, updatedAt: at });
  }

  /** 主体级评论；undefined = 清空。 */
  withComment(comment: string | undefined, at: string): MediaEntity {
    if (this.comment === comment) return this;
    return new MediaEntity({ ...this.toSnapshot(), comment, updatedAt: at });
  }

  /**
   * 行级冻结锁（D7）。置位记 lockedAt；撤销清 lockedAt。
   * 锁定/解锁是用户动作（手工编辑路径），非采集行为。
   */
  withLocked(locked: boolean, at: string): MediaEntity {
    if (this.locked === locked) return this;
    return new MediaEntity({
      ...this.toSnapshot(),
      locked,
      lockedAt: locked ? at : undefined,
      updatedAt: at,
    });
  }

  /** 用户选定的主平台（D3；与采集来源/可得性不同轴）。 */
  withPrimaryPlatform(platform: Platform | string, at: string): MediaEntity {
    const next = platform instanceof Platform ? platform : Platform.fromString(platform);
    if (!next) throw new RangeError(`Invalid primary platform: ${String(platform)}`);
    if (this.primaryPlatform?.equals(next)) return this;
    return new MediaEntity({ ...this.toSnapshot(), primaryPlatform: next, updatedAt: at });
  }

  // ---- Queries ----

  get isRated(): boolean {
    return this.rating.isRated;
  }

  /** 是否冻结（采集 ingest 据此跳过字段写入；链接不受限）。 */
  get isLocked(): boolean {
    return this.locked;
  }

  // ---- Serialisation ----

  toSnapshot(): MediaEntitySnapshot {
    const snapshot: MediaEntitySnapshot = {
      id: this.id.toString(),
      kind: this.kind.id,
      genres: [...this.genres],
      status: this.status.toNumber(),
      rating: this.rating.toNumber(),
      locked: this.locked,
      updatedAt: this.updatedAt,
    };
    if (this.title !== undefined) snapshot.title = this.title;
    if (this.originalTitle !== undefined) snapshot.originalTitle = this.originalTitle;
    if (this.year !== undefined) snapshot.year = this.year;
    if (this.summary !== undefined) snapshot.summary = this.summary;
    if (this.posterUrl !== undefined) snapshot.posterUrl = this.posterUrl;
    if (this.backdropUrl !== undefined) snapshot.backdropUrl = this.backdropUrl;
    if (this.runtime !== undefined) snapshot.runtime = this.runtime;
    if (this.seasons.length > 0) snapshot.seasons = this.seasons.map((season) => ({ ...season }));
    if (this.comment !== undefined) snapshot.comment = this.comment;
    if (this.lockedAt !== undefined) snapshot.lockedAt = this.lockedAt;
    if (this.primaryPlatform !== undefined)
      snapshot.primaryPlatform = this.primaryPlatform.toString();
    if (this.sources !== undefined) snapshot.sources = { ...this.sources };
    if (this.origin !== undefined) snapshot.origin = this.origin;
    if (this.schemaVersion !== undefined) snapshot.schemaVersion = this.schemaVersion;
    if (this.recordVersion !== undefined) snapshot.recordVersion = this.recordVersion;
    return snapshot;
  }

  toString(): string {
    return `[MediaEntity ${this.id} ${this.kind.id}${this.title ? ` "${this.title}"` : ''}]`;
  }
}

function invalidId(raw: unknown): never {
  throw new RangeError(`Invalid media id: ${String(raw)}`);
}

function invalidKind(raw: unknown): never {
  throw new RangeError(
    `Invalid media kind: ${String(raw)} (expected movie/tv/music/book/game/product)`,
  );
}

/** 补丁 → 新快照（纯函数）：缺席键不动；`null` 从快照删键（序列化口径 = 缺席）。 */
function applyMetadataPatch(
  snapshot: MediaEntitySnapshot,
  patch: MediaMetadataPatch,
): MediaEntitySnapshot {
  const out: MediaEntitySnapshot = { ...snapshot, genres: [...snapshot.genres] };
  const mutable = out as unknown as Record<string, unknown>;
  const keys: Array<keyof MediaMetadataPatch> = [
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
  for (const key of keys) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (value === null || value === undefined) {
      delete mutable[key];
      continue;
    }
    mutable[key] =
      key === 'genres'
        ? [...(value as readonly string[])]
        : key === 'seasons'
          ? (value as readonly MediaSeason[]).map((season) => ({ ...season }))
          : value;
  }
  return out;
}
