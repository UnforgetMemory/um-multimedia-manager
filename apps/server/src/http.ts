/**
 * node:http 轻量胶水：JSON 读写与边界错误（ADR-028 D2「自建路由/校验，量小」）。
 * 无框架依赖；错误经 HttpError 携带状态码，由 app.ts 统一翻译为响应。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { contentTypeRejection, isJsonContentType } from './content-type';
import { compressBuffer, isCompressible, pickEncoding } from './compression';

export class HttpError extends Error {
  readonly status: number;
  /**
   * 是否必须在**响应后关闭连接**。
   *
   * 用于「请求体没读完就报错」的场合（如 413 超限）：客户端还在发 body，服务端却已经
   * 决定拒绝——若继续 keep-alive 复用这条连接，未被消费的字节会被当成**下一个请求的
   * 起始**（HTTP/1.1 的请求走私面 / 解析错乱）。此时必须显式 `Connection: close`，
   * 由 Node 在响应结束后关闭套接字并丢弃残留数据。
   */
  readonly closeConnection: boolean;

  constructor(status: number, message: string, closeConnection = false) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.closeConnection = closeConnection;
  }
}

/**
 * 64MB：sync 整包（单 store ≤50k 条，宽裕上界 ~20MB）与 upsert 批（≤1000 条）
 * 都要放得下；仅回环可达，body 上限是坏输入护栏而非安全边界（超过即 413）。
 */
const MAX_BODY_BYTES = 64 * 1024 * 1024;

/**
 * media 写接口（seasons/episodes 元数据）专用上限：防止超大 JSON 阻塞事件循环。
 * 与契约侧的 `MEDIA_SEASONS_MAX_BYTES`（3MB）配套：契约先拒掉必然超限的形状，
 * 这里兜住「整包 media 请求」的最终体积（含 links/fields 余量）。
 */
export const MEDIA_BODY_MAX_BYTES = 4 * 1024 * 1024;

/** 标注/轻量写接口专用上限。 */
export const MARK_BODY_MAX_BYTES = 256 * 1024;

/**
 * 读取并解析 JSON body。
 *
 * 先强制校验 `Content-Type: application/json`（见 content-type.ts）：跨站「简单请求」
 * 用 text/plain / form 编码可以不经预检直达本地无鉴权 server —— 拒绝它们是 CSRF 纵深防御。
 */
export async function readJsonBody(
  req: IncomingMessage,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<unknown> {
  const contentType = req.headers['content-type'];
  const raw = Array.isArray(contentType) ? contentType[0] : contentType;
  if (!isJsonContentType(raw)) {
    throw new HttpError(415, contentTypeRejection(raw));
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    // 超限时**请求体还没读完**：必须要求关闭连接，否则残留字节会污染这条 keep-alive 连接。
    if (size > maxBytes) {
      throw new HttpError(413, `Request body too large (limit ${maxBytes} bytes)`, true);
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) throw new HttpError(400, 'Empty request body');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

/**
 * 标记「本次响应只发头」（HEAD 请求）。
 *
 * 为什么需要：node:http **不会**自动为 HEAD 省略 body —— 若不主动处理，HEAD 请求会
 * 收到完整 body（违反 RFC 9110），或（我们此前的行为）因路由只匹配 GET 而直接 404。
 * 而 HEAD 是监控探针、缓存代理、\`curl -I\` 的默认手段。
 */
const HEAD_ONLY = Symbol('umm.headOnly');

/** 把响应标记为「只发头」（HEAD 语义）。 */
export function markHeadOnly(res: ServerResponse): void {
  (res as ServerResponse & { [HEAD_ONLY]?: boolean })[HEAD_ONLY] = true;
}

/** 当前响应是否只发头。 */
export function isHeadOnly(res: ServerResponse): boolean {
  return (res as ServerResponse & { [HEAD_ONLY]?: boolean })[HEAD_ONLY] === true;
}

/**
 * 发送 JSON。**默认按 Accept-Encoding 压缩**（br → gzip）。
 *
 * 为什么不压缩就发：列表响应可达百 KB 级（探针实测 60 部电影 110 KB），
 * 浏览器解析这份 JSON 的成本随库规模线性增长；压缩后通常只剩 1/10。
 * 回环传输不是瓶颈，但客户端解析是。
 *
 * @param acceptEncoding 请求的 Accept-Encoding（由调用方从 req.headers 取）
 */
export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  acceptEncoding?: string | null,
): void {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  const contentType = 'application/json; charset=utf-8';
  const encoding = isCompressible(contentType, payload.length)
    ? pickEncoding(acceptEncoding)
    : null;

  if (encoding === null) {
    res.writeHead(status, {
      'content-type': contentType,
      // HEAD 也要给出与 GET 相同的 content-length（这是 HEAD 的语义价值）。
      'content-length': String(payload.length),
    });
    if (isHeadOnly(res)) {
      res.end();
      return;
    }
    res.end(payload);
    return;
  }

  const compressed = compressBuffer(payload, encoding);
  res.writeHead(status, {
    'content-type': contentType,
    'content-encoding': encoding,
    // 同一 URL 的响应随编码变化：代理/缓存必须按 Accept-Encoding 分键。
    vary: 'accept-encoding',
    'content-length': String(compressed.length),
  });
  if (isHeadOnly(res)) {
    res.end();
    return;
  }
  res.end(compressed);
}
