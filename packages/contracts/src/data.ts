/**
 * Shared data shapes —— 跨进程/跨存储的线形与导出格式（W4 自 types/index.ts 迁入）。
 *
 * 消费方：app 侧经 `@/types` barrel 再导出保持既有导入面；
 * `messages.ts` 直接引用本模块。
 */
import type { StoreRecordSnapshot } from '@umm/domain/record/store-record';
import type { AppSettings } from './settings';

// ==================== Store Record ====================

export type { StoreRecordSnapshot };

/** @deprecated Use StoreRecordSnapshot — kept for backward compatibility. */
export type StoreRecord = StoreRecordSnapshot;

// ==================== Export / Import ====================

export interface ExportData {
  schema: 'umm-export';
  version: 2;
  exportedAt: string;
  stores: {
    [storeName: string]: Record<string, StoreRecord>; // key → StoreRecord
  };
  settings?: Partial<AppSettings>;
}

// ==================== PT ID Cache ====================

/** PT torrent → platform ID cache entry */
export interface PtIdCacheEntry {
  ptUrl: string; // PT torrent URL (normalized key)
  doubanId?: string; // e.g., "movie::37332784"
  imdbId?: string; // e.g., "movie::tt1375666"
  updatedAt: string; // ISO 8601
  schemaVersion?: number; // Cache entry schema version (0 or undefined = legacy)
}

// ==================== Adult AV ID ====================

/** Adult AV ID record (unified for javdb, sehuatang, etc.) */
export interface AdultAvId {
  source: 'javdb' | 'sehuatang' | 'mukaku';
  id: string; // AV ID uppercase
  url: string; // Source page URL
  rating: number; // 0-10
  updatedAt: string; // ISO 8601
}

/** Input for adding adult AV IDs */
export interface AdultAvIdInput {
  id: string;
  rating?: number;
  url?: string;
  updatedAt?: string;
}

// ==================== Migration Status ====================

export interface MigrationStatus {
  currentRecordVersion: number;
  currentCacheVersion: number;
  currentExportVersion: number;
  minSupportedRecordVersion: number;
  minSupportedExportVersion: number;
  recordMigrationSteps: number;
  cacheMigrationSteps: number;
}

// ==================== WebDAV Sync Preview (ADR-027) ====================

/**
 * 同步计划模式：`sync` 走并集合并（幂等、永不减少记录）；`upload`/`download`
 * 保持显式覆盖/恢复语义，仅纳入预检与风险确认。
 */
export type SyncPlanMode = 'sync' | 'upload' | 'download';

/** 单表执行方向；`merge` 仅在 `sync` 模式出现。 */
export type SyncPlanDirection = 'upload' | 'download' | 'merge' | 'skip';

/** 预检产出的逐表对照行 —— 决定 UI 风险提示与执行侧指纹的字段集。 */
export interface SyncPlanRow {
  key: string;
  localCount: number;
  remoteCount: number;
  /**
   * 该侧最新记录时间；**计数为 0 或非合并数据集（如 `__settings__`）时为空串** ——
   * 那两种情况下的时间戳没有含义（本地空表由「现在」占位），透出会误导。
   */
  localLatest: string;
  remoteLatest: string;
  hashEqual: boolean;
  direction: SyncPlanDirection;
  /** 预估丢失记录数；`sync` 恒为 0（非零即合并语义回退的回归哨兵）。 */
  lossEstimate: number;
  /** `upload`：本地空而远端有数据 ⇒ 远端 dataset 将成不可达孤儿。 */
  orphansRemote: boolean;
  /**
   * `download`：本地版本会被云端覆盖 —— 覆盖两种情况：① 本地 `updatedAt` 更晚；
   * ② 两侧时间戳相同但 `hashEqual === false`（内容不同，下载按既有语义以云端为准）。
   * 后者原先不告警，会让「同时间戳、内容有别」的本地修订（典型是注释）被静默回退。
   */
  revertsNewer: boolean;
}

export interface SyncPlanTotals {
  upload: number;
  download: number;
  merge: number;
  skip: number;
  lossEstimate: number;
  orphaned: number;
  revertsNewer: number;
}

/** 预检结果（只读，未落任何数据）。 */
export interface SyncPreview {
  mode: SyncPlanMode;
  rows: SyncPlanRow[];
  totals: SyncPlanTotals;
}

// ==================== Statistics ====================

export interface Statistics {
  total: number;
  movie: number;
  tv: number;
  music: number;
  book: number;
  douban: number;
  imdb: number;
  neodb: number;
  tmdb: number;
  bilibili: number;
  youtube: number;
  bangumi: number;
}
