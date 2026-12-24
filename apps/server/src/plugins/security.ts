/**
 * 接入层安全护栏：安全响应头 + Host 白名单（防 DNS rebinding）。
 * 语义与改造前 node:http 版一致（ADR-028 D2 / plan §8.3），仅移植到 Fastify 钩子。
 */
import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../config';
import { checkRequestHost } from '../http-host';

export function registerSecurity(app: FastifyInstance, config: ServerConfig): void {
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');

    const hostValues =
      req.raw.headersDistinct?.host ??
      (typeof req.headers.host === 'string' ? [req.headers.host] : []);
    const decision = checkRequestHost(hostValues, {
      configuredHost: config.host,
      localAddress: req.raw.socket.localAddress,
    });
    if (!decision.allowed) {
      reply.header('connection', 'close');
      await reply
        .code(403)
        .send({ error: `Host not allowed (${decision.reason ?? 'unexpected'})` });
    }
  });
}
