/**
 * HTTP 响应压缩的共用原语（静态资源与 JSON API 同用）。
 *
 * 背景：压缩逻辑此前只存在于 `static.ts`（静态产物 br→gzip），**JSON API 完全没压缩**。
 * 探针实测：60 部电影的列表响应 **110 KB** 明文，而同一份数据 br 后只有约 1/10。
 * 本机回环传输不是瓶颈，但**浏览器解析 110 KB JSON 的成本是真实开销**，且这个数字
 * 随库里条目数线性增长（列表页 200 条 + 分集摘要）。
 *
 * 抽成独立模块的原因：
 * - 静态层按「文件 + ETag」缓存压缩结果，API 层按「响应体哈希」——**缓存键策略不同**，
 *   所以缓存留在各自调用方，本模块只负责「选编码 + 压缩」这段纯逻辑。
 * - 便于单测（不需要起 HTTP）。
 */
import zlib from 'node:zlib';

export type HttpEncoding = 'br' | 'gzip';

/** 小于该体积不值得压缩（省下的字节抵不过头开销）。 */
export const MIN_COMPRESS_BYTES = 1024;

/**
 * 按 `Accept-Encoding` 选编码（br 优先；`*` 视为可接受 gzip）。
 *
 * 注意：**不处理 `identity;q=0`、`br;q=0` 这类 q 值**——浏览器实际很少发，
 * 且我们的响应即使不压缩也能正常解析（压缩是优化不是正确性）。
 */
export function pickEncoding(acceptEncoding: string | null | undefined): HttpEncoding | null {
  if (!acceptEncoding) return null;
  const value = acceptEncoding.toLowerCase();
  if (/\bbr\b/.test(value)) return 'br';
  if (/\bgzip\b/.test(value) || /\*/.test(value)) return 'gzip';
  return null;
}

/**
 * 压缩任意 buffer。
 * @param level brotli 质量/ gzip 级别；默认 brotli 5 / gzip 6（吞吐与压缩比折中）。
 */
export function compressBuffer(data: Buffer, encoding: HttpEncoding, level?: number): Buffer {
  if (encoding === 'br') {
    return zlib.brotliCompressSync(data, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: level ?? 5,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      },
    });
  }
  return zlib.gzipSync(data, { level: level ?? 6 });
}

/** 值得压缩的 content-type（文本类；图片/字体/已压缩格式跳过）。 */
const COMPRESSIBLE_TYPE =
  /^(?:text\/|application\/(?:json|javascript|xml|xhtml\+xml)|image\/svg\+xml)/i;

/**
 * 该响应是否值得压缩：体积够大 且 content-type 是文本类。
 *
 * JSON API 的 content-type 是 `application/json` → 命中；
 * `application/octet-stream`（未知文件）与图片/字体 → 跳过。
 */
export function isCompressible(contentType: string | undefined, byteLength: number): boolean {
  if (byteLength < MIN_COMPRESS_BYTES) return false;
  if (contentType === undefined) return false;
  return COMPRESSIBLE_TYPE.test(contentType.split(';')[0]?.trim() ?? '');
}
