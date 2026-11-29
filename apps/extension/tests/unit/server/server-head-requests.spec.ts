import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * HEAD 请求语义（RFC 9110）。
 *
 * 发现路径：准备监控/缓存代理场景时用探针实测，**HEAD 一律 404**——包括 `/health`
 * 和静态资源。原因是路由只匹配 `req.method === 'GET'`。而 HEAD 是监控探针、缓存代理、
 * `curl -I` 的默认手段：拿不到 200 就等于「服务不可用」。
 *
 * 正确语义：HEAD = GET 的头，但不发 body；`content-length` 必须与 GET 一致
 * （否则缓存代理/客户端算不出资源大小）。node:http **不会**自动省略 body，必须自己做。
 */
function makeWebDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-head-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>umm</title>');
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  // 大于 MIN_COMPRESS_BYTES(1024) 才走压缩分支，覆盖「HEAD + 压缩」这条组合
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'x'.repeat(4096));
  fs.writeFileSync(path.join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  // 不可压缩扩展名（.png 不在 COMPRESSIBLE 里）：用于验证「不压缩」分支的 content-length，
  // 且不受 fetch 默认 accept-encoding 影响。
  fs.writeFileSync(path.join(dir, 'assets', 'blob.png'), Buffer.alloc(4096, 7));
  return dir;
}

async function start(webDir?: string): Promise<{ app: ServerApp; base: string; webDir: string }> {
  const dir = webDir ?? makeWebDir();
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: dir,
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}`, webDir: dir };
}

/**
 * 发裸 HTTP GET 并返回响应体的**原始字节数**（不经 fetch 自动解压）。
 * fetch 会按 content-encoding 自动解码，无法用它验证「HEAD 的压缩后长度与 GET 一致」。
 */
function rawBodyLength(
  base: string,
  pathname: string,
  headers: Record<string, string> = {},
): Promise<{ length: number; compressed: boolean; status: number }> {
  const target = new URL(base);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: target.hostname, port: target.port, path: pathname, method: 'GET', headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            length: Buffer.concat(chunks).length,
            compressed: res.headers['content-encoding'] !== undefined,
            status: res.statusCode ?? 0,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test.describe('HEAD 请求语义', () => {
  test('HEAD /health：200 且与 GET 同 content-length，无 body', async () => {
    const { app, base } = await start();
    try {
      const head = await fetch(`${base}/health`, { method: 'HEAD' });
      expect(head.status, 'HEAD /health 不再 404').toBe(200);
      expect(head.headers.get('content-type')).toContain('application/json');
      const headLength = head.headers.get('content-length');
      expect(headLength, 'HEAD 必须给出 content-length').not.toBeNull();
      expect(await head.text(), 'HEAD 不得返回 body').toBe('');

      const get = await fetch(`${base}/health`);
      const getBody = await get.text();
      expect(Number(headLength), 'content-length 必须与 GET 实际字节数一致').toBe(
        Buffer.byteLength(getBody, 'utf8'),
      );
    } finally {
      await app.close();
    }
  });

  test('HEAD /api/media 等只读接口：状态与 GET 一致', async () => {
    const { app, base } = await start();
    try {
      for (const p of ['/api/media', '/api/marks', '/api/stores', '/api/server-info']) {
        const head = await fetch(`${base}${p}`, { method: 'HEAD' });
        const get = await fetch(`${base}${p}`);
        expect(head.status, `HEAD ${p}`).toBe(get.status);
        expect(get.status, p).toBe(200);
        expect(await head.text(), `HEAD ${p} 无 body`).toBe('');
      }
    } finally {
      await app.close();
    }
  });

  test('HEAD 静态资源：200 + 正确 content-type + 压缩后的 content-length', async () => {
    const { app, base, webDir } = await start();
    try {
      // 不可压缩类型（.png 不在 COMPRESSIBLE 内）：无论 accept-encoding 如何，长度 = 原文件字节数
      const plain = await fetch(`${base}/assets/blob.png`, { method: 'HEAD' });
      expect(plain.status).toBe(200);
      expect(plain.headers.get('content-type')).toContain('image/png');
      expect(plain.headers.get('content-encoding'), '.png 不压缩').toBeNull();
      expect(Number(plain.headers.get('content-length'))).toBe(4096);
      expect(await plain.text()).toBe('');

      // 可压缩类型：未声明 accept-encoding 时服务端不压缩，长度同样 = 原文件字节数
      const jsPlain = await fetch(`${base}/assets/app.js`, {
        method: 'HEAD',
        headers: { 'accept-encoding': 'identity' },
      });
      expect(jsPlain.headers.get('content-type')).toContain('javascript');
      expect(await jsPlain.text()).toBe('');

      // 协商 br：长度 = 压缩后字节数（与 GET 一致），但 HEAD 仍不发 body
      const compressed = await fetch(`${base}/assets/app.js`, {
        method: 'HEAD',
        headers: { 'accept-encoding': 'br' },
      });
      expect(compressed.status).toBe(200);
      expect(compressed.headers.get('content-encoding')).toBe('br');
      const compressedLength = Number(compressed.headers.get('content-length'));
      expect(compressedLength, '压缩后应更小').toBeLessThan(4096);
      expect(await compressed.text()).toBe('');

      // 与 GET 的实际压缩字节数对齐——注意 fetch **会自动解压**，
      // 所以必须用裸 http 请求取原始（未解压）字节，否则比的是 4096 vs 13。
      const rawCompressed = await rawBodyLength(base, '/assets/app.js', {
        'accept-encoding': 'br',
      });
      expect(rawCompressed.compressed, 'GET 原始响应确实是压缩的').toBe(true);
      expect(compressedLength, 'HEAD 的 content-length = GET 的原始压缩字节数').toBe(
        rawCompressed.length,
      );

      // 确认文件确实存在于 webDir（防「测试自己造了个空目录」式假绿）
      expect(fs.existsSync(path.join(webDir, 'assets', 'app.js'))).toBe(true);
    } finally {
      await app.close();
      fs.rmSync(webDir, { recursive: true, force: true });
    }
  });

  test('HEAD 不存在的路径：回落 index（SPA）与 GET 同结果', async () => {
    const { app, base, webDir } = await start();
    try {
      const head = await fetch(`${base}/some/spa/route`, { method: 'HEAD' });
      expect(head.status, 'SPA 回落').toBe(200);
      expect(head.headers.get('content-type')).toContain('html');
      expect(await head.text()).toBe('');

      const get = await fetch(`${base}/some/spa/route`);
      expect(get.status).toBe(200);
    } finally {
      await app.close();
      fs.rmSync(webDir, { recursive: true, force: true });
    }
  });

  test('HEAD 的 ETag 条件请求：304 且无 body', async () => {
    const { app, base, webDir } = await start();
    try {
      const first = await fetch(`${base}/icon.svg`, { method: 'HEAD' });
      const etag = first.headers.get('etag');
      expect(etag).not.toBeNull();

      const conditional = await fetch(`${base}/icon.svg`, {
        method: 'HEAD',
        headers: { 'if-none-match': etag! },
      });
      expect(conditional.status).toBe(304);
      expect(await conditional.text()).toBe('');
    } finally {
      await app.close();
      fs.rmSync(webDir, { recursive: true, force: true });
    }
  });

  test('HEAD 不写库（只读语义不被 HEAD 破坏）', async () => {
    const { app, base } = await start();
    try {
      // 用 GET 与 HEAD 各打一遍，确认媒体数量不变
      await fetch(`${base}/api/media`, { method: 'HEAD' });
      await fetch(`${base}/api/marks`, { method: 'HEAD' });
      const media = (await (await fetch(`${base}/api/media`)).json()) as { total: number };
      expect(media.total).toBe(0);
    } finally {
      await app.close();
    }
  });

  test('OPTIONS 仍是 404（不假装支持 CORS 预检）', async () => {
    const { app, base } = await start();
    try {
      const res = await fetch(`${base}/api/media`, { method: 'OPTIONS' });
      expect(res.status, 'OPTIONS 不实现 CORS，保持 404').toBe(404);
    } finally {
      await app.close();
    }
  });
});
