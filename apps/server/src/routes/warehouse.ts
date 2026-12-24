/**
 * 数据仓库分析/搜索路由（本期新增业务面）。
 *
 * 这些端点体现「中台底座」的分析能力：全库概览、跨实体检索、服务流事件观测。
 * 它们只读现有 SQLite，不引入新表或新权威源。
 */
import {
  warehouseEventsQuerySchema,
  warehouseAuditCleanupRequestSchema,
  warehouseAuditQuerySchema,
  warehouseSearchQuerySchema,
} from '@umm/contracts/api-warehouse';
import { HttpError } from '../http';
import { getOverview, search } from '../warehouse/analytics';
import { getAudit } from '../warehouse/audit';
import { cleanupOrphanLinks } from '../warehouse/audit';
import type { RouteRegistrar } from './deps';

function formatIssues(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  return issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

export const warehouseRoutes: RouteRegistrar = (app, deps) => {
  app.get('/api/warehouse/overview', async () => ({
    overview: getOverview(
      deps.ctx.db,
      deps.ctx.repo.listTables().map((table) => table.store),
    ),
  }));

  app.get('/api/warehouse/audit', async (req) => {
    const parsed = warehouseAuditQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    return {
      audit: getAudit(
        deps.ctx.db,
        deps.ctx.repo.listTables().map((table) => table.store),
        parsed.data.deep === '1',
      ),
    };
  });

  app.post('/api/warehouse/audit/cleanup', async (req) => {
    const parsed = warehouseAuditCleanupRequestSchema.safeParse(req.body as unknown);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid cleanup request: ${formatIssues(parsed.error.issues)}`);
    }
    const result = cleanupOrphanLinks(deps.ctx.db);
    if (result.deletedMarkLinks > 0 || result.deletedProviderLinks > 0) {
      deps.ctx.events.emit('audit.cleanup', result);
    }
    return result;
  });

  app.get('/api/warehouse/search', async (req) => {
    const parsed = warehouseSearchQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    const { q, limit, offset, source } = parsed.data;
    return search(
      deps.ctx.db,
      deps.ctx.repo.listTables().map((table) => table.store),
      q,
      limit,
      { offset, source },
    );
  });

  app.get('/api/warehouse/events', async (req) => {
    const parsed = warehouseEventsQuerySchema.safeParse(req.query as Record<string, unknown>);
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    return { events: deps.ctx.events.list(parsed.data.limit), total: deps.ctx.events.size };
  });
};
