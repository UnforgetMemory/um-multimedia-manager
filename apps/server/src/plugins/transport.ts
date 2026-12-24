/**
 * 传输层：JSON 响应压缩（br → gzip），沿用 compression.ts 的共用原语。
 *
 * 不依赖 @fastify/compress 插件：保持 createApp 同步可调用（既有测试直接对
 * app.server.listen() 发请求），同时保留改造前「列表响应压到 1/10」的性能语义。
 */
import type { FastifyInstance } from 'fastify';
import { Transform } from 'node:stream';
import { compressBuffer, isCompressible, pickEncoding } from '../compression';
import { HttpError } from '../http';
import { contentTypeRejection, isJsonContentType } from '../content-type';
import type { ServerConfig } from '../config';

function bodyLimitFor(pathname: string, config: ServerConfig): number {
  if (pathname === '/api/ingest/records') return 64 * 1024 * 1024;
  if (pathname.startsWith('/api/marks') || pathname.endsWith('/marks')) {
    return config.markBodyMaxBytes;
  }
  if (pathname.startsWith('/api/media') || pathname === '/api/ingest/media') {
    return config.mediaBodyMaxBytes;
  }
  return 64 * 1024 * 1024;
}

export function registerTransport(app: FastifyInstance, config: ServerConfig): void {
  // 体积上限必须在 JSON 解析之前生效（超限载荷可能根本不是合法 JSON）。
  // 用 preParsing 的 Transform 边读边计数，超限即抛 HttpError(413)。
  app.addHook('preParsing', (req, _reply, payload, done) => {
    const BODY_METHODS = new Set(['POST', 'PATCH', 'PUT']);
    if (!BODY_METHODS.has(req.method.toUpperCase())) {
      done(null, payload);
      return;
    }
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const limit = bodyLimitFor(pathname, config);
    let size = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > limit) {
          callback(new HttpError(413, `Request body too large (limit ${limit} bytes)`, true));
          return;
        }
        callback(null, chunk);
      },
    });
    payload.pipe(counter);
    done(null, counter);
  });

  // 写接口 Content-Type 闸门（CSRF 纵深防御）。Fastify 自带 text/plain 解析器，
  // 若不显式拒绝，text/plain 会以 400（zod 形状错误）而非 415 返回。
  const BODY_METHODS = new Set(['POST', 'PATCH', 'PUT']);
  app.addHook('preValidation', async (req) => {
    if (!BODY_METHODS.has(req.method.toUpperCase())) return;
    const rawValue = req.headers['content-type'];
    const raw = Array.isArray(rawValue) ? rawValue[0] : rawValue;
    if (!isJsonContentType(raw)) throw new HttpError(415, contentTypeRejection(raw));

    // 端点级体积上限：body 已完整读入后再判定，避免提前关连接造成客户端 ECONNRESET。
    if (req.body !== undefined) {
      const size = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      const limit = bodyLimitFor(pathname, config);
      if (size > limit) {
        throw new HttpError(413, `Request body too large (limit ${limit} bytes)`, true);
      }
    }
  });

  // 与 content-type.ts 同口径：application/*+json（如 merge-patch+json）也按 JSON 解析。
  // application/json 由 Fastify 内建解析器处理，这里只补 +json 变体，避免重复注册。
  app.addContentTypeParser(
    /^application\/[a-z0-9.+-]+\+json$/i,
    { parseAs: 'string' },
    (_req, body, done) => {
      const text = String(body ?? '');
      if (text === '') {
        done(new HttpError(400, 'Empty request body'), undefined);
        return;
      }
      try {
        done(null, JSON.parse(text) as unknown);
      } catch {
        done(new HttpError(400, 'Invalid JSON body'), undefined);
      }
    },
  );

  app.addHook('onSend', async (req, reply, payload) => {
    if (payload === null) return payload;
    const acceptEncoding = req.headers['accept-encoding'];
    const encoding = pickEncoding(
      Array.isArray(acceptEncoding) ? acceptEncoding[0] : acceptEncoding,
    );
    if (encoding === null) return payload;

    const buffer = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    const contentType = String(reply.getHeader('content-type') ?? '');
    if (!isCompressible(contentType, buffer.length)) return payload;

    const compressed = compressBuffer(buffer, encoding);
    reply.header('content-encoding', encoding);
    reply.header('vary', 'accept-encoding');
    reply.header('content-length', String(compressed.length));
    return compressed;
  });
}
