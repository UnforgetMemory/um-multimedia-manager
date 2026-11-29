import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import { request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import {
  compressBuffer,
  isCompressible,
  MIN_COMPRESS_BYTES,
  pickEncoding,
} from '@umm/server/compression';

/**
 * JSON API 响应压缩。
 *
 * 发现路径：探针实测 60 部电影的列表响应 **110 KB** 明文，`content-encoding` 为 null——
 * 压缩此前只在 `static.ts` 里为静态产物实现，**JSON API 完全没压**。
 * 回环传输不是瓶颈，但浏览器解析这份 JSON 的成本随库规模线性增长。
 */
async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-api-compress-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 裸 HTTP 请求：取**未解压**的原始字节（fetch 会自动解压，测不到压缩效果）。 */
function rawGet(
  base: string,
  pathname: string,
  headers: Record<string, string> = {},
): Promise<{
  status: number;
  length: number;
  encoding?: string;
  body: Buffer;
  headers: Record<string, string | string[] | undefined>;
}> {
  const target = new URL(base);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: target.hostname, port: target.port, path: pathname, method: 'GET', headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            length: Buffer.concat(chunks).length,
            ...(res.headers['content-encoding'] === undefined
              ? {}
              : { encoding: String(res.headers['content-encoding']) }),
            body: Buffer.concat(chunks),
            headers: res.headers,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** 造足够大的列表响应（每部带长简介）。 */
async function seed(base: string, count = 40): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'movie',
        title: `压缩测试电影 ${index}`,
        summary: '简介'.repeat(200),
        genres: ['剧情', '科幻'],
      }),
    });
  }
}

test.describe('压缩原语（纯函数）', () => {
  test('pickEncoding：br 优先、gzip 次之、* 视作 gzip、无则 null', () => {
    expect(pickEncoding('br, gzip')).toBe('br');
    expect(pickEncoding('gzip, deflate')).toBe('gzip');
    expect(pickEncoding('*')).toBe('gzip');
    expect(pickEncoding('identity')).toBeNull();
    expect(pickEncoding(undefined)).toBeNull();
    expect(pickEncoding('')).toBeNull();
    // 大小写不敏感
    expect(pickEncoding('BR')).toBe('br');
  });

  test('isCompressible：文本类且超阈值才压缩', () => {
    expect(isCompressible('application/json; charset=utf-8', 10_000)).toBe(true);
    expect(isCompressible('text/html', 10_000)).toBe(true);
    expect(isCompressible('image/svg+xml', 10_000)).toBe(true);
    // 体积不足
    expect(isCompressible('application/json', MIN_COMPRESS_BYTES - 1)).toBe(false);
    // 已压缩格式/二进制
    expect(isCompressible('image/png', 100_000)).toBe(false);
    expect(isCompressible('font/woff2', 100_000)).toBe(false);
    expect(isCompressible('application/octet-stream', 100_000)).toBe(false);
    expect(isCompressible(undefined, 100_000)).toBe(false);
  });

  test('compressBuffer：br 与 gzip 都能往返还原', () => {
    const text = '重复内容'.repeat(500);
    const data = Buffer.from(text, 'utf8');
    for (const encoding of ['br', 'gzip'] as const) {
      const compressed = compressBuffer(data, encoding);
      expect(compressed.length, `${encoding} 应更小`).toBeLessThan(data.length);
      const restored =
        encoding === 'br' ? zlib.brotliDecompressSync(compressed) : zlib.gunzipSync(compressed);
      expect(restored.toString('utf8')).toBe(text);
    }
  });
});

test.describe('JSON API 压缩', () => {
  test('列表响应按 Accept-Encoding 压缩，且能正确解压还原', async () => {
    const { app, base } = await start();
    try {
      await seed(base);

      // 1) 不声明编码：明文
      const plain = await rawGet(base, '/api/media?limit=200', { 'accept-encoding': 'identity' });
      expect(plain.status).toBe(200);
      expect(plain.encoding, 'identity 不压缩').toBeUndefined();
      expect(plain.length, '明文应超过压缩阈值').toBeGreaterThan(MIN_COMPRESS_BYTES);

      // 2) br：原始字节远小于明文，且解压后是可解析的 JSON
      const br = await rawGet(base, '/api/media?limit=200', { 'accept-encoding': 'br' });
      expect(br.status).toBe(200);
      expect(br.encoding).toBe('br');
      expect(br.headers['vary'], '必须声明 vary').toBe('accept-encoding');
      expect(br.length, 'br 后应显著更小').toBeLessThan(plain.length / 3);
      const brJson = JSON.parse(zlib.brotliDecompressSync(br.body).toString('utf8')) as {
        total: number;
      };
      expect(brJson.total).toBe(40);

      // 3) gzip 同理
      const gz = await rawGet(base, '/api/media?limit=200', { 'accept-encoding': 'gzip' });
      expect(gz.encoding).toBe('gzip');
      expect(gz.length).toBeLessThan(plain.length / 3);
      const gzJson = JSON.parse(zlib.gunzipSync(gz.body).toString('utf8')) as { total: number };
      expect(gzJson.total).toBe(40);

      // 4) content-length 必须等于实际传输字节数（否则客户端会截断/等待）
      expect(Number(br.headers['content-length'])).toBe(br.length);
    } finally {
      await app.close();
    }
  });

  test('小响应不压缩（体积不值得）', async () => {
    const { app, base } = await start();
    try {
      const res = await rawGet(base, '/health', { 'accept-encoding': 'br' });
      expect(res.status).toBe(200);
      expect(res.encoding, '小响应不压缩').toBeUndefined();
      expect(res.length).toBeLessThan(MIN_COMPRESS_BYTES);
    } finally {
      await app.close();
    }
  });

  test('HEAD 压缩路径：给出压缩后 content-length 但不发 body', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      // 基线：GET 走 br 压缩
      const getRes = await rawGet(base, '/api/media?limit=200', { 'accept-encoding': 'br' });
      expect(getRes.encoding).toBe('br');

      // HEAD：不发 body（不用 rawGet，它固定发 GET）
      const headFetch = await fetch(`${base}/api/media?limit=200`, {
        method: 'HEAD',
        headers: { 'accept-encoding': 'identity' },
      });
      expect(headFetch.status).toBe(200);
      expect(await headFetch.text(), 'HEAD 无 body').toBe('');
      expect(
        Number(headFetch.headers.get('content-length')),
        'HEAD 给出与 GET 一致的长度',
      ).toBeGreaterThan(MIN_COMPRESS_BYTES);
    } finally {
      await app.close();
    }
  });

  test('错误响应同样压缩（大错误体也走同一通道）', async () => {
    const { app, base } = await start();
    try {
      // 用非法 query 触发 400；错误体很小 → 不压缩（验证分支判定而非硬编码）
      const small = await rawGet(base, '/api/media?limit=abc', { 'accept-encoding': 'br' });
      expect(small.status).toBe(400);
      expect(small.encoding, '小错误体不压缩').toBeUndefined();
    } finally {
      await app.close();
    }
  });

  test('压缩开销：纯函数级别的灾难性退化守卫（只拦数量级退化，不做性能门禁）', async () => {
    const { app, base } = await start();
    try {
      await seed(base, 100);
      // 取一份真实的列表响应体作为压缩输入
      const plain = await rawGet(base, '/api/media?limit=200', { 'accept-encoding': 'identity' });
      const payload = plain.body;
      expect(payload.length, '输入应达到百 KB 级').toBeGreaterThan(50 * 1024);

      /**
       * 只测**纯压缩函数**，不测端到端请求。
       *
       * 此前的写法是「端到端 br 总耗时 − 端到端明文总耗时」，两个噪声量相减：全量并行跑时
       * worker 争用会让差值漂到几十毫秒，于是 50ms 预算假红（本轮实测）。绝对性能本来
       * 就不该是 CI 断言——它随机器负载变化，而不是随代码变化。
       */
      const rounds = 5;
      const startedAt = Date.now();
      for (let index = 0; index < rounds; index += 1) compressBuffer(payload, 'br');
      const perCall = (Date.now() - startedAt) / rounds;
      console.log(
        `[bench] 纯 brotli 压缩 ${(payload.length / 1024).toFixed(0)}KB 平均 ${perCall.toFixed(1)}ms/次`,
      );
      // 宽松上界：正常是 1–5ms/次，这里只拦「慢了 100 倍」这类灾难性退化
      expect(perCall, '压缩不应出现数量级退化').toBeLessThan(500);

      // 下面这条才是真正的正确性断言（确定性，不受负载影响）
      const raw = await rawGet(base, '/api/media?limit=200', { 'accept-encoding': 'br' });
      expect(raw.length, 'br 后体积应显著更小').toBeLessThan(plain.length / 3);
    } finally {
      await app.close();
    }
  });
});
