/**
 * 可观测性：访问日志（stderr，默认只记错误与慢请求）+ 请求规模控制。
 * 语义沿用改造前 access-log.ts；Fastify 生命周期下用 onRequest/onResponse 钩子实现。
 */
import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config';
import { normalizeLogPath } from '../access-log';

const startedAt = new WeakMap<object, bigint>();

export function registerObservability(app: FastifyInstance, config: ServerConfig): void {
  if (config.accessLog === 'off') return;

  app.addHook('onRequest', async (req) => {
    startedAt.set(req, process.hrtime.bigint());
  });

  app.addHook('onResponse', async (req, reply) => {
    const begin = startedAt.get(req);
    if (begin === undefined) return;
    const durationMs = Number(process.hrtime.bigint() - begin) / 1e6;
    const status = reply.statusCode;
    const isError = status >= 400;
    const isSlow = durationMs >= config.slowRequestMs;
    if (config.accessLog === 'errors' && !isError && !isSlow) return;
    const flags = [isError ? 'error' : '', isSlow ? 'slow' : ''].filter(Boolean).join(',');
    process.stderr.write(
      `[umm-server] ${req.method} ${normalizeLogPath(req.url)} ${status} ${durationMs.toFixed(1)}ms` +
        (flags === '' ? '' : ` (${flags})`) +
        '\n',
    );
  });
}
