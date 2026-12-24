/**
 * 统一错误出口：把领域/传输错误翻译为稳定的 JSON 形状。
 * HttpError 保留既有语义；Fastify 内建解析错误码映射到同口径状态码。
 */
import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http';

const FASTIFY_STATUS: Record<string, number> = {
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 415,
  FST_ERR_CTP_BODY_TOO_LARGE: 413,
  FST_ERR_CTP_INVALID_JSON_BODY: 400,
  FST_ERR_CTP_EMPTY_JSON_BODY: 400,
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: 400,
  FST_ERR_BAD_URL: 400,
};

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof HttpError) {
      if (error.closeConnection) reply.header('connection', 'close');
      reply.code(error.status).send({ error: error.message });
      return;
    }
    const fastifyError = error as { code?: string; message?: string };
    const code = fastifyError.code;
    const mapped = code === undefined ? undefined : FASTIFY_STATUS[code];
    if (mapped !== undefined) {
      const message =
        code === 'FST_ERR_BAD_URL'
          ? 'Malformed percent-encoding in URL'
          : (fastifyError.message ?? 'Invalid request');
      reply.code(mapped).send({ error: message });
      return;
    }
    req.log.error(error);
    reply.code(500).send({ error: 'Internal server error' });
  });
}
