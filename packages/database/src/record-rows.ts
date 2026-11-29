/**
 * records 表行 ↔ StoreRecord 快照的显式映射（纯函数；JSON 列容错解析）。
 *
 * 读取侧的容错口径与 app 的 `normalizeStoreRecord` 一致：损坏 JSON 视为缺席
 * （linkedIds → {}、sources → undefined），绝不抛错中断读路径；深度字段校验
 * 归 ingest 边界（复用 app 共享归一器）负责。
 */
import type { StoreRecordSnapshot } from '@umm/domain/record/store-record';

export interface RecordRow {
  store: string;
  key: string;
  id: string | null;
  url: string;
  status: number;
  rating: number;
  comment: string | null;
  updatedAt: string;
  linkedIds: string;
  primaryPlatform: string | null;
  sources: string | null;
  schemaVersion: number | null;
  recordVersion: number | null;
}

export function toRow(store: string, key: string, snapshot: StoreRecordSnapshot): RecordRow {
  return {
    store,
    key,
    id: snapshot.id ?? null,
    url: snapshot.url,
    status: snapshot.status,
    rating: snapshot.rating,
    comment: snapshot.comment ?? null,
    updatedAt: snapshot.updatedAt,
    linkedIds: JSON.stringify(snapshot.linkedIds ?? {}),
    primaryPlatform: snapshot.primaryPlatform ?? null,
    sources: snapshot.sources ? JSON.stringify(snapshot.sources) : null,
    schemaVersion: snapshot.schemaVersion ?? null,
    recordVersion: snapshot.recordVersion ?? null,
  };
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function fromRow(row: RecordRow): StoreRecordSnapshot {
  const linkedIdsRaw = parseJson(row.linkedIds);
  const sourcesRaw = parseJson(row.sources);

  const snapshot: StoreRecordSnapshot = {
    url: row.url,
    status: row.status,
    rating: row.rating,
    updatedAt: row.updatedAt,
    linkedIds: isPlainObject(linkedIdsRaw) ? (linkedIdsRaw as Record<string, string>) : {},
  };
  if (row.id !== null) snapshot.id = row.id;
  if (row.comment !== null) snapshot.comment = row.comment;
  if (row.primaryPlatform !== null) snapshot.primaryPlatform = row.primaryPlatform;
  if (isPlainObject(sourcesRaw)) {
    snapshot.sources = sourcesRaw as StoreRecordSnapshot['sources'];
  }
  if (row.schemaVersion !== null) snapshot.schemaVersion = row.schemaVersion;
  if (row.recordVersion !== null) snapshot.recordVersion = row.recordVersion;
  return snapshot;
}
