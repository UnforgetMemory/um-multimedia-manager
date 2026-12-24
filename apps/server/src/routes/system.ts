/**
 * 系统端点：/health（真碰库）+ /api/server-info（只读诊断）。
 * 语义与改造前一致；Fastify 自动处理 HEAD（exposeHeadRoutes）。
 */
import { CURRENT_SCHEMA_VERSION } from '@umm/database/migrations';
import type { RouteRegistrar } from './deps';

export const systemRoutes: RouteRegistrar = (app, deps) => {
  app.get('/health', async (_req, reply) => {
    try {
      const count = (table: string): number =>
        (deps.ctx.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
      return {
        ok: true,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        operations: { media: count('media_operation'), marks: count('mark_operation') },
      };
    } catch (error) {
      reply.code(503);
      return {
        ok: false,
        db: 'error',
        error:
          '数据库不可用：' +
          (error instanceof Error ? error.message : String(error)) +
          '。请检查磁盘/权限；若库文件损坏可用 npm run db:restore 从迁移前备份恢复。',
      };
    }
  });

  app.get('/api/server-info', async () => ({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    limits: {
      mediaBodyMaxBytes: deps.config.mediaBodyMaxBytes,
      markBodyMaxBytes: deps.config.markBodyMaxBytes,
    },
    operationRetentionDays: deps.config.operationRetentionDays,
    backupKeepCount: deps.config.backupKeepCount,
    integrity: deps.integrity,
  }));
};
