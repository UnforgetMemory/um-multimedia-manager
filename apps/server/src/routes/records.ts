/**
 * 记录镜像 + 分析前置路由：ingest / stores / records 列表与单条。
 * 边界校验一律经 @umm/contracts 的 zod（单一权威），SQL 全参数化。
 */
import { ingestRecordsRequestSchema, listRecordsQuerySchema } from '@umm/contracts/api';
import { fromRow, type RecordRow } from '@umm/database/record-rows';
import { isTableName, tableForEntry } from '@umm/database/store-tables';
import { HttpError } from '../http';
import { decodeIdSegment } from '../path-decode';
import type { RouteRegistrar } from './deps';

function formatIssues(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  return issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

export const recordRoutes: RouteRegistrar = (app, deps) => {
  app.post('/api/ingest/records', { bodyLimit: 64 * 1024 * 1024 }, async (req) => {
    const parsed = ingestRecordsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid ingest payload: ${formatIssues(parsed.error.issues)}`);
    }
    const { store, mode, entries } = parsed.data;
    for (const { key } of entries) {
      if (!tableForEntry(store, key)) {
        throw new HttpError(400, `Invalid entry key (expected "{type}::{id}"): ${key}`);
      }
    }
    if (mode === 'sync') {
      return deps.flow.run('ingest.records.sync', { store, entries }, deps.ctx);
    }
    return deps.flow.run('ingest.records.upsert', { store, entries }, deps.ctx);
  });

  app.get('/api/stores', async () => ({
    stores: deps.ctx.repo.listTables(),
  }));

  app.get('/api/records', async (req) => {
    const parsed = listRecordsQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    const { store, status, q, limit, offset } = parsed.data;
    if (!deps.ctx.repo.hasTable(store)) {
      return { entries: [], total: 0 };
    }
    const where: string[] = [];
    const params: unknown[] = [];
    if (status !== undefined) {
      where.push('status = ?');
      params.push(status);
    }
    if (q !== undefined && q !== '') {
      const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      where.push(
        "(key LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR comment LIKE ? ESCAPE '\\')",
      );
      params.push(`%${escaped}%`, `%${escaped}%`, `%${escaped}%`);
    }
    const clause = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
    const rows = deps.ctx.db
      .prepare(`SELECT * FROM "${store}"${clause} ORDER BY key LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as RecordRow[];
    const total =
      (
        deps.ctx.db.prepare(`SELECT COUNT(*) AS n FROM "${store}"${clause}`).get(...params) as
          | { n: number }
          | undefined
      )?.n ?? 0;
    return {
      entries: rows.map((row) => ({ key: row.key, record: fromRow(row) })),
      total,
    };
  });

  app.get('/api/records/:store/:key', async (req) => {
    const { store: rawStore, key: rawKey } = req.params as { store: string; key: string };
    const store = decodeIdSegment(rawStore, 'store', 64);
    const key = decodeIdSegment(rawKey, 'key', 256);
    if (!isTableName(store)) {
      throw new HttpError(400, 'store must be a lowercase table name like "douban_movie"');
    }
    const row = deps.ctx.repo.hasTable(store)
      ? (deps.ctx.db.prepare(`SELECT * FROM "${store}" WHERE key = ?`).get(key) as
          | RecordRow
          | undefined)
      : undefined;
    if (!row) throw new HttpError(404, `Record not found: ${store}/${key}`);
    return { key: row.key, record: fromRow(row) };
  });

  // 旧端点对「缺 key 段」显式回 400；Fastify 路由匹配不到两段时会落到 404，
  // 这里补一条单段路由维持 wire 语义。
  app.get('/api/records/:store', async () => {
    throw new HttpError(400, 'Expected /api/records/{store}/{key}');
  });
};
