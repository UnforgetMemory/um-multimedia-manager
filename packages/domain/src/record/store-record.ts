/**
 * StoreRecord Aggregate Root
 *
 * The central aggregate for a media item that a user has tracked.
 * Every StoreRecord belongs to a specific platform+type combination
 * (identified by a composite store key) and carries:
 *  - Current **watch status** (none / wishlist / done)
 *  - A **rating** (0–10, 0.5-step granularity)
 *  - An optional **comment**
 *  - Cross-platform **links** (e.g. a Douban record linked to the same
 *    movie on IMDb)
 *  - Optimistic concurrency version for safe concurrent writes
 *
 * @remarks
 * All mutation methods return a **new** StoreRecord instance — the
 * original is never modified. Use {@link toSnapshot} to serialise
 * for persistence.
 */
import { Status } from './status';
import { Rating } from './rating';
import { MediaId } from '../identity/media-id';
import { Platform } from '../platform/platform';
import type { MetadataSources } from './metadata-sources';

export class StoreRecord {
  /**
   * Internal stable identity (ADR-028 / data-model.md §3.1).
   * Legacy rows lack it until the next write stamps one — absence is a legal state.
   */
  readonly id: MediaId | undefined;

  /** Canonical URL of the media on this platform. */
  readonly url: string;

  /** Watch/listen/read status. */
  readonly status: Status;

  /** User rating (0 = unrated). */
  readonly rating: Rating;

  /** Optional user comment. */
  readonly comment: string | undefined;

  /** ISO-8601 timestamp of the last update. */
  readonly updatedAt: string;

  /**
   * Cross-platform links: maps platform name → store key.
   * e.g. { "imdb": "movie::tt1375666", "douban": "movie::37332784" }
   */
  readonly linkedIds: Readonly<Record<string, string>>;

  /**
   * User-selected primary platform (data-model §3.5) — distinct from the
   * collection source, availability set, and per-field provenance.
   * Unset = no user choice recorded (derivation rule is external to this aggregate).
   */
  readonly primaryPlatform: Platform | undefined;

  /**
   * Field-level provenance — lightweight (data-model §3.3): which source last
   * wrote each field. Writers land with the extraction/provenance spike; this
   * aggregate carries the shape only.
   */
  readonly sources: MetadataSources | undefined;

  /** Schema version for migration support. */
  readonly schemaVersion: number | undefined;

  /**
   * Optimistic concurrency version.
   * Passed through unchanged by domain mutations; incremented by the
   * repository layer on write to detect conflicting concurrent updates.
   */
  readonly recordVersion: number | undefined;

  constructor(params: StoreRecordParams) {
    this.id =
      params.id instanceof MediaId
        ? params.id
        : params.id
          ? (MediaId.fromString(params.id) ?? undefined)
          : undefined;
    this.url = params.url;
    this.status = params.status instanceof Status ? params.status : Status.require(params.status);
    this.rating = params.rating instanceof Rating ? params.rating : Rating.require(params.rating);
    this.comment = params.comment;
    this.updatedAt = params.updatedAt ?? new Date().toISOString();
    this.linkedIds = Object.freeze({ ...params.linkedIds }) as Readonly<Record<string, string>>;
    this.primaryPlatform =
      params.primaryPlatform instanceof Platform
        ? params.primaryPlatform
        : params.primaryPlatform
          ? (Platform.fromString(params.primaryPlatform) ?? undefined)
          : undefined;
    this.sources = params.sources ? Object.freeze({ ...params.sources }) : undefined;
    this.schemaVersion = params.schemaVersion;
    this.recordVersion = params.recordVersion;
    Object.freeze(this);
  }

  // ---- Factories ----

  /**
   * Create a fresh (empty) record for the given URL.
   * Status is set to NONE, rating to UNRATED.
   */
  static fresh(url: string, linkedIds?: Record<string, string>): StoreRecord {
    return new StoreRecord({
      id: MediaId.generate(),
      url,
      status: Status.NONE,
      rating: Rating.UNRATED,
      linkedIds: linkedIds ?? {},
      updatedAt: new Date().toISOString(),
    });
  }

  /**
   * Reconstruct a StoreRecord from a previously-serialised snapshot.
   * This is the inverse of {@link toSnapshot}.
   */
  static fromSnapshot(snapshot: StoreRecordSnapshot): StoreRecord {
    return new StoreRecord({
      id: snapshot.id ? (MediaId.fromString(snapshot.id) ?? undefined) : undefined,
      primaryPlatform: snapshot.primaryPlatform,
      sources: snapshot.sources,
      url: snapshot.url,
      status: Status.fromCode(snapshot.status) ?? Status.NONE,
      rating: Rating.fromNumber(snapshot.rating) ?? Rating.UNRATED,
      comment: snapshot.comment,
      updatedAt: snapshot.updatedAt,
      linkedIds: snapshot.linkedIds,
      schemaVersion: snapshot.schemaVersion,
      recordVersion: snapshot.recordVersion,
    });
  }

  // ---- Status transitions (all return NEW instances) ----

  /** Mark as watched/done. */
  markAsWatched(): StoreRecord {
    return this.withStatus(this.status.markAsDone());
  }

  /** Add to wishlist. */
  markAsWishlisted(): StoreRecord {
    return this.withStatus(this.status.markAsWishlist());
  }

  /** Clear any status (back to none). */
  clearStatus(): StoreRecord {
    return this.withStatus(this.status.clear());
  }

  /**
   * Attach the internal stable identity — legacy-row stamping only (ADR-028).
   * Idempotent for an equal id. Deliberately does NOT touch `updatedAt`:
   * identity stamping is not a user edit and must not influence WebDAV
   * merge semantics (newer-wins by updatedAt).
   */
  withId(id: MediaId): StoreRecord {
    if (this.id?.equals(id)) return this;
    return new StoreRecord({ ...this.toSnapshot(), id });
  }

  /**
   * Set the user-selected primary platform (data-model §3.5).
   * This IS a user edit — `updatedAt` advances (unlike identity stamping).
   */
  withPrimaryPlatform(platform: Platform | string): StoreRecord {
    const next = platform instanceof Platform ? platform : Platform.fromString(platform);
    if (!next) throw new RangeError(`Invalid primary platform: ${String(platform)}`);
    if (this.primaryPlatform?.equals(next)) return this;
    return new StoreRecord({
      ...this.toSnapshot(),
      primaryPlatform: next,
      updatedAt: new Date().toISOString(),
    });
  }

  private withStatus(newStatus: Status): StoreRecord {
    if (this.status.equals(newStatus)) return this;
    return new StoreRecord({
      ...this.toSnapshot(),
      status: newStatus,
      updatedAt: new Date().toISOString(),
      recordVersion: this.recordVersion,
    });
  }

  // ---- Rating ----

  /**
   * Update the rating. Returns a new record.
   * Accepts a number (validated through Rating) or a Rating instance.
   */
  updateRating(value: number | Rating): StoreRecord {
    const newRating = value instanceof Rating ? value : Rating.fromNumber(value);
    if (!newRating) throw new RangeError(`Invalid rating value: ${value}`);
    if (this.rating.equals(newRating)) return this;
    return new StoreRecord({
      ...this.toSnapshot(),
      rating: newRating,
      updatedAt: new Date().toISOString(),
      recordVersion: this.recordVersion,
    });
  }

  // ---- Comment ----

  /** Update the comment. Pass undefined to clear it. */
  withComment(comment: string | undefined): StoreRecord {
    if (this.comment === comment) return this;
    return new StoreRecord({
      ...this.toSnapshot(),
      comment,
      updatedAt: new Date().toISOString(),
      recordVersion: this.recordVersion,
    });
  }

  // ---- Links ----

  /**
   * Add a cross-platform link.
   *
   * @param platform - Target platform name (e.g. "imdb").
   * @param storeKey - Store key on that platform (e.g. "movie::tt1375666").
   */
  addLink(platform: string, storeKey: string): StoreRecord {
    const next = { ...this.linkedIds, [platform]: storeKey };
    return new StoreRecord({
      ...this.toSnapshot(),
      linkedIds: next,
      updatedAt: new Date().toISOString(),
      recordVersion: this.recordVersion,
    });
  }

  /** Remove a cross-platform link for the given platform. */
  removeLink(platform: string): StoreRecord {
    if (!(platform in this.linkedIds)) return this;
    const next = { ...this.linkedIds };
    delete next[platform];
    return new StoreRecord({
      ...this.toSnapshot(),
      linkedIds: next,
      updatedAt: new Date().toISOString(),
      recordVersion: this.recordVersion,
    });
  }

  /** Merge links from another record. Existing keys are overwritten. */
  mergeLinks(other: StoreRecord): StoreRecord {
    const next = { ...this.linkedIds, ...other.linkedIds };
    if (
      Object.keys(next).length === Object.keys(this.linkedIds).length &&
      Object.entries(next).every(([k, v]) => this.linkedIds[k] === v)
    ) {
      return this;
    }
    return new StoreRecord({
      ...this.toSnapshot(),
      linkedIds: next,
      updatedAt: new Date().toISOString(),
      recordVersion: this.recordVersion,
    });
  }

  // ---- Queries ----

  /** True when this record has been watched/done. */
  get isWatched(): boolean {
    return this.status.isDone;
  }

  /** True when this record is on the wishlist. */
  get isWishlisted(): boolean {
    return this.status.isWishlist;
  }

  /** True when carries an active status (wishlist or done). */
  get isActive(): boolean {
    return this.status.isActive;
  }

  /** True when the user has given a rating > 0. */
  get isRated(): boolean {
    return this.rating.isRated;
  }

  /** Number of cross-platform links. */
  get linkCount(): number {
    return Object.keys(this.linkedIds).length;
  }

  // ---- Serialisation ----

  /** Serialise to a plain object suitable for IndexedDB storage. */
  toSnapshot(): StoreRecordSnapshot {
    return {
      id: this.id?.toString(),
      primaryPlatform: this.primaryPlatform?.toString(),
      sources: this.sources ? { ...this.sources } : undefined,
      url: this.url,
      status: this.status.toNumber(),
      rating: this.rating.toNumber(),
      comment: this.comment,
      updatedAt: this.updatedAt,
      linkedIds: { ...this.linkedIds },
      schemaVersion: this.schemaVersion,
      recordVersion: this.recordVersion,
    };
  }

  toString(): string {
    const s = this.status.isActive ? this.status.label : 'No status';
    return `[StoreRecord ${this.url}] ${s}, rating=${this.rating}`;
  }
}

/** Plain serialisable form of StoreRecord (matches IndexedDB schema). */
export interface StoreRecordSnapshot {
  /** Internal stable identity (ADR-028); absent on legacy rows until next write. */
  id?: string;
  /**
   * User-selected primary platform id (Platform.KNOWN member); absent = unset.
   * Not to be folded with collection source / availability / per-field source.
   */
  primaryPlatform?: string;
  /** Field-level provenance (lightweight, data-model §3.3); absent = no registrations. */
  sources?: MetadataSources;
  url: string;
  status: number;
  rating: number;
  comment?: string;
  updatedAt: string;
  linkedIds: Record<string, string>;
  schemaVersion?: number;
  recordVersion?: number;
  /**
   * DB 层派生索引字段（v15，仅成人三表 jav_ids/usav_ids/sehuatang_ids 使用）：
   * store 键去掉 `${source}::` 前缀后的番号后缀，供 `avId` 索引精确查询。
   * 非领域状态——由写侧（MediaDatabase.put/batchPut）按键重算维护；
   * 读侧白名单（normalizeStoreRecord）会剥离它，域内工厂不产出该字段。
   */
  avId?: string;
}

/** Parameters for constructing a StoreRecord. */
export interface StoreRecordParams {
  /** Accepts a MediaId or its string form (normalised in the constructor), mirroring Status/Rating. */
  id?: MediaId | string;
  /** Accepts a Platform or its string id (normalised in the constructor). */
  primaryPlatform?: Platform | string;
  sources?: MetadataSources;
  url: string;
  status: Status | number;
  rating: Rating | number;
  comment?: string;
  updatedAt?: string;
  linkedIds?: Record<string, string>;
  schemaVersion?: number;
  recordVersion?: number;
}
