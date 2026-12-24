/**
 * 治理护栏：可选 service token（写接口）+ 可选限流（内存滑动窗口）。
 *
 * 全部用同步钩子实现，不引入需要 async ready 的 Fastify 插件——这样 createApp
 * 保持同步，既有测试可直接对 app.server.listen() 发请求（兼容改造前测试面）。
 * 默认两者都关闭：未配置新 env 时行为与改造前完全一致。
 */
import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WINDOW_MS = 60_000;

export function registerGovernance(app: FastifyInstance, config: ServerConfig): void {
  if (config.rateLimitMax > 0) {
    const hits = new Map<string, number[]>();
    app.addHook('onRequest', async (req, reply) => {
      const now = Date.now();
      const key = req.ip;
      const recent = (hits.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
      if (recent.length >= config.rateLimitMax) {
        reply.header('retry-after', '60');
        await reply.code(429).send({ error: 'Too many requests' });
        return;
      }
      recent.push(now);
      hits.set(key, recent);
    });
  }

  if (config.serviceToken !== undefined && config.serviceToken !== '') {
    const token = config.serviceToken;
    app.addHook('onRequest', async (req, reply) => {
      if (READ_METHODS.has(req.method.toUpperCase())) return;
      if (req.headers['x-umm-token'] !== token) {
        await reply.code(401).send({ error: 'Unauthorized: invalid or missing X-UMM-Token' });
      }
    });
  }
}
