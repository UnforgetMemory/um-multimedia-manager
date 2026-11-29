/**
 * Core Type Definitions —— app 侧类型枢纽（barrel）。
 *
 * W4（2026-10-09）起：消息协议与跨进程数据形状的**权威定义在 `@umm/contracts`**，
 * 本文件 re-export 以保持 app 侧 `@/types` 的既有导入面；app 内部类型
 * （RecordStoreName / WebDAV 远端元数据）留在本文件。
 * UrlIdentity 亦于 P7（2026-10-09）下沉 `@umm/contracts/url-identity`（适配器层共用）。
 */

// ==================== Message protocol → @umm/contracts/messages ====================

export type {
  MessageType,
  MessagePayloadMap,
  ToastType,
  RuntimeMessageEnvelope,
  ResponseMessageMap,
  MessageResponse,
  MessageSuccess,
  LocalServerSyncResult,
} from '@umm/contracts/messages';

// ==================== Settings mirror → @umm/contracts/settings ====================

export type {
  WebDAVSettings,
  NeoDBSettings,
  LogLevel,
  DebugSettings,
  AppSettings,
} from '@umm/contracts/settings';

// ==================== Shared data shapes → @umm/contracts/data ====================

export type {
  StoreRecordSnapshot,
  StoreRecord,
  ExportData,
  PtIdCacheEntry,
  AdultAvId,
  AdultAvIdInput,
  MigrationStatus,
  SyncPlanMode,
  SyncPlanDirection,
  SyncPlanRow,
  SyncPlanTotals,
  SyncPreview,
  Statistics,
} from '@umm/contracts/data';

// ==================== URL Identity → @umm/contracts/url-identity（P7 迁入） ====================

export type { UrlIdentity } from '@umm/contracts/url-identity';

// ==================== Valid record store names（app：IDB store 集合） ====================

/** Valid record store names */
export type RecordStoreName =
  | 'douban_records'
  | 'imdb_records'
  | 'neodb_records'
  | 'tmdb_records'
  | 'bilibili_records'
  | 'youtube_records'
  | 'bangumi_records'
  | 'jav_ids'
  | 'usav_ids'
  | 'sehuatang_ids';

// ==================== Dataset Meta (WebDAV)（app：远端 meta.json 文件格式） ====================

export interface DatasetMeta {
  key: string; // store name, e.g. "douban_records"
  hash: string; // SHA-256 hex of sorted dataset content
  updatedAt: string; // ISO 8601, latest record update time
  recordCount: number; // number of records in this dataset
  dataVersion: number; // schema version for this dataset — v2 起哈希签名字段集随版本轴确定（v1 为歧义带，读侧逐代尝试）
}

export interface RemoteMeta {
  schema: 'umm-meta';
  version: 1;
  generatedAt: string;
  datasets: DatasetMeta[];
}
