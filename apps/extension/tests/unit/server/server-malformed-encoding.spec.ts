import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import { request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * 畸形 URL 编码必须 400，不能 500。
 *
 * 缺陷发现：用一次性探针实测协议层边界时发现
 *   GET /api/media/%zz       -> 500 Internal server error
 *   GET /api/records/x/%E0%A4%A -> 500
 * 原因是 `decodeURIComponent()` 遇畸形百分号编码抛 URIError，裸调用冒到顶层 500。
 * 这不是服务端故障而是**客户端发了坏请求**；500 还会让 access log 记成 error，
 * 排障时把「客户端乱来」误导成「服务端有问题」。
 *
 * 另一处顺带修正：`/api/media/`（尾斜杠、空 id）此前报「id exceeds length bound」
 * ——空值不是超长，文案应区分「缺失」与「超长」。
 */
async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-decode-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 发裸 HTTP 请求（fetch/URL 会自行归一化，测不到畸形编码的真实输入面）。 */
function rawRequest(
  base: string,
  rawPath: string,
  method = 'GET',
): Promise<{ status: number; body: string }> {
  const target = new URL(base);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: target.hostname, port: target.port, path: rawPath, method },
      (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test.describe('畸形 URL 编码', () => {
  test('畸形百分号编码：400 且文案说明是编码问题（不再是 500）', async () => {
    const { app, base } = await start();
    try {
      const cases = [
        '/api/media/%zz',
        '/api/media/%E0%A4%A',
        // marks 的详情路由只有 PATCH/DELETE；GET 不存在是该路径的 404（与编码无关）
        '/api/records/douban_movie/%zz',
        '/api/media/%zz/marks',
      ];
      for (const rawPath of cases) {
        const res = await rawRequest(base, rawPath);
        expect(res.status, `${rawPath} 应为 400 而非 500`).toBe(400);
        expect(res.body, rawPath).toContain('Malformed percent-encoding');
      }

      // PATCH/DELETE marks：畸形 id 同样要 400
      for (const method of ['PATCH', 'DELETE']) {
        const res = await rawRequest(base, '/api/marks/%zz', method);
        expect(res.status, `${method} /api/marks/%zz`).toBe(400);
        expect(res.body).toContain('Malformed percent-encoding');
      }
    } finally {
      await app.close();
    }
  });

  test('空 id：文案区分「缺失」与「超长」（此前一律报超长，误导）', async () => {
    const { app, base } = await start();
    try {
      const empty = await rawRequest(base, '/api/media/');
      expect(empty.status).toBe(400);
      expect(empty.body).toContain('must not be empty');
      expect(empty.body, '空值不应报超长').not.toContain('exceeds length bound');

      const tooLong = await rawRequest(base, `/api/media/${'x'.repeat(80)}`);
      expect(tooLong.status).toBe(400);
      expect(tooLong.body).toContain('exceeds length bound');
    } finally {
      await app.close();
    }
  });

  test('合法编码仍然工作（回归保护）', async () => {
    const { app, base } = await start();
    try {
      // 建一个条目，然后用 URL 编码的 id 读回
      const created = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'movie', title: '编码测试' }),
      });
      expect(created.status).toBe(201);
      const id = ((await created.json()) as { media: { id: string } }).media.id;

      // 正常 id（UUID）不需要转义
      const direct = await rawRequest(base, `/api/media/${id}`);
      expect(direct.status).toBe(200);

      // 百分号编码后的同一 id 也能解析
      const encoded = await rawRequest(base, `/api/media/${encodeURIComponent(id)}`);
      expect(encoded.status).toBe(200);

      // 不存在的 id → 404（不是 400）
      const missing = await rawRequest(base, '/api/media/does-not-exist');
      expect(missing.status).toBe(404);
    } finally {
      await app.close();
    }
  });

  test('records 的 store/key 段同样受保护', async () => {
    const { app, base } = await start();
    try {
      // 畸形 key
      const badKey = await rawRequest(base, '/api/records/douban_movie/%zz');
      expect(badKey.status).toBe(400);
      expect(badKey.body).toContain('Malformed percent-encoding');

      // 合法但不存在 → 404
      const missing = await rawRequest(base, '/api/records/douban_movie/movie%3A%3A1');
      expect([200, 404]).toContain(missing.status);
    } finally {
      await app.close();
    }
  });
});
