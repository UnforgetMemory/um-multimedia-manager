/**
 * media 主体路由：列表/详情/手工 CRUD/采集 ingest/seasons 审计。
 * 业务编排在 @umm/application + flow 层，本文件只做边界校验与错误翻译。
 */
import {
  deleteMediaQuerySchema,
  listMediaQuerySchema,
  mediaFacetsQuerySchema,
  mediaBackupResponseSchema,
  mediaCreateRequestSchema,
  mediaIngestRequestSchema,
  mediaSeasonsSchema,
  mediaUpdateRequestSchema,
  seasonsAuditQuerySchema,
} from '@umm/contracts/api-media';
import type { MediaBackupImportResult, MediaBackupResponse } from '@umm/contracts/api-media';
import {
  MediaNotFoundError,
  MediaOperationConflictError,
  MediaVersionConflictError,
  ProviderLinkConflictError,
} from '@umm/database/media-repository';
import { HttpError } from '../http';
import { decodeIdSegment } from '../path-decode';
import { toMediaEntryResponse, toMediaEntrySummary } from '../media-wire';
import type { MediaCreateFlowInput } from '../flow/flows';
import type { MediaDeleteFlowInput } from '../flow/flows';
import type { MediaImportFlowInput } from '../flow/flows';
import type { RouteRegistrar } from './deps';

function formatIssues(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  return issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

export const mediaRoutes: RouteRegistrar = (app, deps) => {
  app.post('/api/ingest/media', async (req) => {
    const parsed = mediaIngestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        `Invalid media ingest payload: ${formatIssues(parsed.error.issues)}`,
      );
    }
    try {
      return await deps.flow.run(
        'ingest.media',
        { origin: parsed.data.origin, entries: parsed.data.entries },
        deps.ctx,
      );
    } catch (err) {
      if (err instanceof ProviderLinkConflictError) throw new HttpError(409, err.message);
      throw err;
    }
  });

  app.get('/api/media/seasons-audit', async (req) => {
    const parsed = seasonsAuditQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success)
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    const { limit, offset } = parsed.data;
    const total = (
      deps.ctx.db.prepare('SELECT COUNT(*) AS c FROM media WHERE seasons IS NOT NULL').get() as {
        c: number;
      }
    ).c;
    const rows = deps.ctx.db
      .prepare(
        'SELECT id, seasons FROM media WHERE seasons IS NOT NULL ORDER BY id LIMIT ? OFFSET ?',
      )
      .all(limit, offset) as Array<{ id: string; seasons: string }>;
    const invalid: Array<{ id: string; issue: string }> = [];
    for (const row of rows) {
      try {
        const parsedSeasons = mediaSeasonsSchema.safeParse(JSON.parse(row.seasons));
        if (!parsedSeasons.success) {
          invalid.push({
            id: row.id,
            issue: parsedSeasons.error.issues[0]?.message ?? 'invalid seasons',
          });
        }
      } catch {
        invalid.push({ id: row.id, issue: 'invalid seasons JSON' });
      }
    }
    return {
      total,
      scanned: rows.length,
      offset,
      nextOffset: offset + rows.length < total ? offset + rows.length : null,
      invalid,
    };
  });

  app.get('/api/media', async (req) => {
    const parsed = listMediaQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success)
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    const page = deps.ctx.media.listMediaWithLinks(parsed.data);
    const statsRow = (
      parsed.data.kind
        ? deps.ctx.db
            .prepare(
              `SELECT COUNT(*) AS total,
                      COALESCE(SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END), 0) AS watched,
                      AVG(CASE WHEN rating > 0 THEN rating END) AS average
                 FROM media WHERE kind = ?`,
            )
            .get(parsed.data.kind)
        : deps.ctx.db
            .prepare(
              `SELECT COUNT(*) AS total,
                      COALESCE(SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END), 0) AS watched,
                      AVG(CASE WHEN rating > 0 THEN rating END) AS average
                 FROM media`,
            )
            .get()
    ) as { total: number; watched: number; average: number | null };
    return {
      entries: page.entries.map(toMediaEntrySummary),
      total: page.total,
      stats: {
        total: statsRow.total,
        watched: statsRow.watched,
        average: statsRow.average === null ? null : Number(statsRow.average.toFixed(2)),
      },
    };
  });

  app.post('/api/media', async (req, reply) => {
    const parsed = mediaCreateRequestSchema.safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, `Invalid media payload: ${formatIssues(parsed.error.issues)}`);
    if (parsed.data.operationId !== undefined) {
      const applied = deps.ctx.media.findMediaOperation(parsed.data.operationId);
      const replay = applied ? deps.ctx.media.findMediaWithLinks(applied.mediaId) : null;
      if (replay) return toMediaEntryResponse(replay);
    }
    try {
      const { id } = await deps.flow.run<MediaCreateFlowInput, { id: string }>(
        'media.create',
        { input: parsed.data, at: new Date().toISOString() },
        deps.ctx,
      );
      const entry = deps.ctx.media.findMediaWithLinks(id);
      if (!entry) throw new HttpError(500, `Media vanished after create: ${id}`);
      reply.code(201);
      return toMediaEntryResponse(entry);
    } catch (err) {
      if (err instanceof ProviderLinkConflictError) throw new HttpError(409, err.message);
      throw err;
    }
  });

  app.get('/api/media/backup', async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return deps.ctx.media.exportLibraryBackup(new Date().toISOString());
  });

  app.post('/api/media/backup/import', async (req) => {
    const parsed = mediaBackupResponseSchema.safeParse(req.body as unknown);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid backup: ${formatIssues(parsed.error.issues)}`);
    }
    return deps.flow.run<MediaImportFlowInput, MediaBackupImportResult>(
      'media.import',
      { backup: parsed.data as MediaBackupResponse, at: new Date().toISOString() },
      deps.ctx,
    );
  });

  app.get('/api/media/facets', async (req) => {
    const parsed = mediaFacetsQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    return deps.ctx.media.getMediaFacets(parsed.data.kind);
  });

  app.get('/api/media/:id', async (req) => {
    const id = decodeIdSegment((req.params as { id: string }).id, 'media id');
    const entry = deps.ctx.media.findMediaWithLinks(id);
    if (!entry) throw new HttpError(404, `Media not found: ${id}`);
    return toMediaEntryResponse(entry);
  });

  app.delete('/api/media/:id', async (req, reply) => {
    const id = decodeIdSegment((req.params as { id: string }).id, 'media id');
    const parsed = deleteMediaQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    try {
      const result = await deps.flow.run<MediaDeleteFlowInput, { deleted: boolean }>(
        'media.delete',
        { id, expectedVersion: parsed.data.expectedVersion },
        deps.ctx,
      );
      if (!result.deleted) throw new HttpError(404, `Media not found: ${id}`);
      reply.code(204).send();
    } catch (err) {
      if (err instanceof MediaVersionConflictError) {
        const current = deps.ctx.media.findMediaWithLinks(id);
        if (!current) throw new HttpError(404, `Media not found: ${id}`);
        reply.code(409);
        return { error: err.message, current: toMediaEntryResponse(current) };
      }
      throw err;
    }
  });

  app.patch('/api/media/:id', async (req, reply) => {
    const id = decodeIdSegment((req.params as { id: string }).id, 'media id');
    const parsed = mediaUpdateRequestSchema.safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, `Invalid media payload: ${formatIssues(parsed.error.issues)}`);
    try {
      await deps.flow.run(
        'media.update',
        { id, input: parsed.data, at: new Date().toISOString() },
        deps.ctx,
      );
    } catch (err) {
      if (err instanceof MediaNotFoundError) throw new HttpError(404, `Media not found: ${id}`);
      if (err instanceof MediaOperationConflictError) throw new HttpError(409, err.message);
      if (err instanceof MediaVersionConflictError) {
        const current = deps.ctx.media.findMediaWithLinks(id);
        if (!current) throw new HttpError(404, `Media not found: ${id}`);
        reply.code(409);
        return { error: err.message, current: toMediaEntryResponse(current) };
      }
      throw err;
    }
    const entry = deps.ctx.media.findMediaWithLinks(id);
    if (!entry) throw new HttpError(500, `Media vanished after update: ${id}`);
    return toMediaEntryResponse(entry);
  });
};
