/**
 * 静态托管兜底：/api 之外的 GET 交 apps/web/dist（生产同源形态）。
 * 复用既有 static.ts 的路径前缀护栏 + ETag/压缩语义，不重写传输细节。
 */
import { serveWebAsset } from '../static';
import type { RouteRegistrar } from './deps';

export const staticRoutes: RouteRegistrar = (app, deps) => {
  app.setNotFoundHandler((req, reply) => {
    const isGet = req.method === 'GET' || req.method === 'HEAD';
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (!isGet || pathname === '/health' || pathname.startsWith('/api')) {
      reply.code(404).send({ error: `Not found: ${req.method} ${pathname}` });
      return;
    }
    // hijack 后 Fastify 不再冲刷 reply.header()：安全头必须直接写到 raw。
    reply.raw.setHeader('x-content-type-options', 'nosniff');
    reply.raw.setHeader('referrer-policy', 'no-referrer');
    reply.raw.setHeader('x-frame-options', 'DENY');
    reply.hijack();
    const handled = serveWebAsset(
      deps.config.webDir,
      pathname,
      reply.raw,
      req.headers['if-none-match'],
      req.headers['accept-encoding'],
      req.method === 'HEAD',
      req.headers['if-modified-since'],
    );
    if (!handled) {
      reply.raw.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      reply.raw.end(JSON.stringify({ error: `Not found: ${req.method} ${pathname}` }));
    }
  });
};
