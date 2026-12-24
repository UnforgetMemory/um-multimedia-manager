/**
 * 备份文件轻量解析（ADR-134）：JSON + 形状守卫，不引 zod（首屏预算）。
 *
 * 导入写库已下沉到 `POST /api/media/backup/import`（服务端单事务）；Web 只负责
 * 选文件/校验/确认。字段内容仍由 server 的 zod 契约兜底。
 */
import type { MediaBackupResponse } from '@umm/contracts/api-media';

export type BackupParseResult =
  | { ok: true; backup: MediaBackupResponse }
  | { ok: false; reason: 'not-json' | 'invalid-format' };

export function parseMediaBackup(text: string): BackupParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, reason: 'not-json' };
  }
  if (!isBackupShape(raw)) return { ok: false, reason: 'invalid-format' };
  return { ok: true, backup: raw };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isBackupShape(value: unknown): value is MediaBackupResponse {
  if (!isRecord(value) || value.formatVersion !== 1 || typeof value.exportedAt !== 'string') {
    return false;
  }
  if (!Array.isArray(value.marks) || !Array.isArray(value.media)) return false;
  for (const mark of value.marks) {
    if (!isRecord(mark) || typeof mark.id !== 'string' || typeof mark.name !== 'string') {
      return false;
    }
    if (typeof mark.createdAt !== 'string') return false;
    if (mark.color !== undefined && typeof mark.color !== 'string') return false;
  }
  for (const entry of value.media) {
    if (!isRecord(entry) || !isRecord(entry.media)) return false;
    const m = entry.media;
    if (typeof m.id !== 'string' || typeof m.kind !== 'string') return false;
    if (!isStringArray(m.genres)) return false;
    if (m.seasons !== undefined && !Array.isArray(m.seasons)) return false;
    if (typeof m.status !== 'number' || typeof m.rating !== 'number') return false;
    if (typeof m.locked !== 'boolean') return false;
    if (!isStringArray(entry.markIds)) return false;
    if (!Array.isArray(entry.links)) return false;
    for (const link of entry.links) {
      if (
        !isRecord(link) ||
        typeof link.platform !== 'string' ||
        typeof link.providerId !== 'string'
      ) {
        return false;
      }
    }
  }
  return true;
}
