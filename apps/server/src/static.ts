/**
 * 构建产物静态服务（生产形态：server 同源托管 apps/web/dist，免代理与 CORS）。
 *
 * 安全纪律：路径**先解码再 resolve**，并以「webDir 前缀」为护栏——解码后的
 * `../` 逃逸一律当未命中（不回落 index，避免给探测者任何信号）；webDir 不存在
 * 则整体不接管（404）。SPA 回落：未命中的普通 GET 回 index.html（前端路由）。
 *
 * 传输纪律：
 * - 缓存：assets（内容哈希）immutable、index.html no-cache、其它 1h；ETag 支持 304。
 * - 压缩：按 `accept-encoding` 协商 br → gzip（仅文本类、且体积值得压）；
 *   压缩结果按 ETag+编码缓存，避免每次请求重复压缩（CPU 抖动）。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ServerResponse } from 'node:http';
import {
  compressBuffer,
  MIN_COMPRESS_BYTES as SHARED_MIN_BYTES,
  pickEncoding as pickSharedEncoding,
  type HttpEncoding,
} from './compression';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** 可压缩的文本类扩展名（图片/字体已压缩，再压反而更大）。 */
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.map']);

/** 小于该体积不值得压缩（与 JSON API 共用同一阈值，见 compression.ts）。 */
const MIN_COMPRESS_BYTES = SHARED_MIN_BYTES;

/** 压缩缓存上限（按 ETag+编码；产物有限，超出即整体清空，简单且不泄漏）。 */
const COMPRESS_CACHE_MAX = 64;
const compressCache = new Map<string, Buffer>();

/**
 * 缓存策略（生产同源托管）：
 * - `/assets/*`：Vite 产物文件名带内容哈希 → 可长期 immutable；
 * - `index.html`：**必须**每次校验，否则新构建会被旧缓存钉住（SPA 入口不可强缓存）；
 * - 其它（favicon 等）：小时级缓存。
 */
function cacheControlFor(filePath: string): string {
  const normalized = filePath.split(path.sep).join('/');
  if (normalized.includes('/assets/')) return 'public, max-age=31536000, immutable';
  if (normalized.endsWith('/index.html')) return 'no-cache';
  return 'public, max-age=3600';
}

/** 编码选择与压缩实现来自 compression.ts（与 JSON API 共用，避免两份实现漂移）。 */
function pickEncoding(acceptEncoding: string | null | undefined): HttpEncoding | null {
  return pickSharedEncoding(acceptEncoding);
}

/** 按 ETag+编码缓存压缩结果（静态产物有限，超出即整体清空）。 */
function compress(data: Buffer, encoding: HttpEncoding, cacheKey: string): Buffer {
  const hit = compressCache.get(cacheKey);
  if (hit !== undefined) return hit;
  const compressed = compressBuffer(data, encoding);
  if (compressCache.size >= COMPRESS_CACHE_MAX) compressCache.clear();
  compressCache.set(cacheKey, compressed);
  return compressed;
}

/**
 * `If-Modified-Since` 是否表示「无需重传」。
 *
 * - 只接受合法日期（`Date.parse` 得 NaN 时视为无该头 → 200，不能误判成 304）；
 * - 比较用「资源 mtime ≤ 客户端持有的时间」；mtime 按秒取整后再比（HTTP 日期精度）。
 */
export function isNotModifiedSince(
  header: string | null | undefined,
  lastModifiedMs: number,
): boolean {
  if (header === undefined || header === null || header.trim() === '') return false;
  const since = Date.parse(header);
  if (Number.isNaN(since)) return false;
  return lastModifiedMs <= since;
}

function sendFile(
  res: ServerResponse,
  filePath: string,
  ifNoneMatch?: string | null,
  acceptEncoding?: string | null,
  headOnly = false,
  ifModifiedSince?: string | null,
): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
  } catch {
    return false;
  }
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const contentType = MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  const cacheControl = cacheControlFor(filePath);
  /**
   * `Last-Modified`：与 ETag 并存的**第二种校验器**。
   *
   * 只有弱 ETag 时，某些代理/缓存层（尤其 `index.html` 那种 `no-cache` 必须回源验证的）
   * 会退化成每次都取完整响应。HTTP 日期精度只到**秒**，所以这里也按秒取整——
   * 否则「同一秒内修改两次」会产生「304 但内容已变」的错误。
   */
  const lastModifiedMs = Math.floor(stat.mtimeMs / 1000) * 1000;
  const lastModified = new Date(lastModifiedMs).toUTCString();
  const baseHeaders: Record<string, string> = {
    'content-type': contentType,
    etag,
    'last-modified': lastModified,
    'cache-control': cacheControl,
    // 同一 URL 的响应随编码变化：代理必须按 Accept-Encoding 分键。
    vary: 'accept-encoding',
  };
  /**
   * 条件请求优先级（RFC 9110 §13.1.3）：**`If-None-Match` 优先于 `If-Modified-Since`**。
   * 两者同时出现时必须先按 ETag 判定；只有客户端没给 ETag 时才看时间。
   * 常见实现 bug 是把两个条件「或」起来，于是 ETag 不匹配但时间未变时会误回 304。
   */
  const etagMatched =
    ifNoneMatch !== undefined && ifNoneMatch !== null && ifNoneMatch.includes(etag);
  const notModified = etagMatched
    ? true
    : ifNoneMatch === undefined || ifNoneMatch === null
      ? isNotModifiedSince(ifModifiedSince, lastModifiedMs)
      : false;
  if (notModified) {
    res.writeHead(304, baseHeaders);
    res.end();
    return true;
  }
  let data: Buffer;
  try {
    data = fs.readFileSync(filePath);
  } catch {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const encoding =
    data.length >= MIN_COMPRESS_BYTES && COMPRESSIBLE.has(ext)
      ? pickEncoding(acceptEncoding)
      : null;
  if (encoding !== null) {
    const compressed = compress(data, encoding, `${etag}:${encoding}`);
    res.writeHead(200, {
      ...baseHeaders,
      'content-encoding': encoding,
      // HEAD 给出与 GET 一致的 content-length（压缩后长度），但不发 body。
      'content-length': String(compressed.length),
    });
    if (headOnly) res.end();
    else res.end(compressed);
    return true;
  }
  res.writeHead(200, { ...baseHeaders, 'content-length': String(data.length) });
  if (headOnly) res.end();
  else res.end(data);
  return true;
}

/** 处理静态请求；返回 true = 已响应（未接管则 false，交还路由层 404）。 */
export function serveWebAsset(
  webDir: string,
  urlPath: string,
  res: ServerResponse,
  ifNoneMatch?: string | null,
  acceptEncoding?: string | null,
  headOnly = false,
  ifModifiedSince?: string | null,
): boolean {
  if (!fs.existsSync(webDir)) return false;

  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return false; // 坏编码 → 当未命中
  }

  const resolved = path.resolve(webDir, '.' + decoded);
  if (resolved !== webDir && !resolved.startsWith(webDir + path.sep)) {
    return false; // 逃逸尝试：不回落、不泄露
  }
  if (sendFile(res, resolved, ifNoneMatch, acceptEncoding, headOnly, ifModifiedSince)) return true;
  return sendFile(
    res,
    path.join(webDir, 'index.html'),
    ifNoneMatch,
    acceptEncoding,
    headOnly,
    ifModifiedSince,
  );
}
