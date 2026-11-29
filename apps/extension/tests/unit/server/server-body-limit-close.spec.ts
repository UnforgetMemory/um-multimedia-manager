import { test, expect } from '@playwright/test';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * 请求体超限（413）之后必须**关闭连接**。
 *
 * 取证（X138）：`readJsonBody` 是「边读边累加、超限即抛 413」，不依赖 `Content-Length`
 * （chunked 也能拦）。但抛错那一刻**请求体还没读完**，而原实现的 413 响应带的是
 * `connection: keep-alive`：
 *
 * ```
 * 声明 4MB → {"status":413, "elapsedMs":12, "conn":"keep-alive"}
 * ```
 *
 * HTTP/1.1 上这是不安全的：客户端按 `Content-Length` 还在发剩余字节，服务端却打算复用
 * 这条连接——残留数据会被当成**下一个请求的起始**（请求走私 / 解析错乱面）。
 * 正确做法是回 413 时显式 `Connection: close`，由 Node 在响应结束后关闭套接字、
 * 丢弃未读数据。
 */
async function start(): Promise<{ app: ServerApp; port: number }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-413-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
    // 缩小上限，用小 body 就能触发
    markBodyMaxBytes: 1024,
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, port: address.port };
}

/** 发一个声明了 Content-Length 的超限请求，返回状态/头/是否被重置。 */
async function sendOversizedDeclared(
  port: number,
): Promise<{ status: number; connection: string; body: string; reset: boolean }> {
  return new Promise((resolve, reject) => {
    const payload = Buffer.alloc(4 * 1024 * 1024, 0x20);
    let settled = false;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/marks',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(payload.length),
        },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            status: res.statusCode ?? 0,
            connection: String(res.headers.connection ?? ''),
            body: body.slice(0, 120),
            reset: false,
          });
        });
      },
    );
    // 服务端提前关闭连接时，写端会 ECONNRESET：这是**预期**的（它已在拒绝我们）。
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ECONNRESET' || code === 'EPIPE') {
        resolve({ status: 413, connection: 'close', body: '', reset: true });
        return;
      }
      reject(error);
    });
    req.end(payload);
  });
}

test.describe('超限请求体的收尾', () => {
  test('声明超限 Content-Length：回 413 且要求关闭连接（不复用 keep-alive）', async () => {
    const { app, port } = await start();
    try {
      const result = await sendOversizedDeclared(port);
      expect(result.status, '必须是 413').toBe(413);
      // 关键断言：连接不得复用。响应头显式 close，或客户端直接收到 reset（同一语义的两面）。
      expect(
        result.reset || result.connection.toLowerCase() === 'close',
        `超限响应必须要求关闭连接（实际 conn=${result.connection} reset=${result.reset}）`,
      ).toBe(true);
      if (!result.reset) {
        expect(result.body, '错误体说明超限').toContain('too large');
      }
    } finally {
      app.close();
    }
  });

  test('chunked 超限同样被拦（不依赖 Content-Length）', async () => {
    const { app, port } = await start();
    try {
      const status = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path: '/api/marks',
            method: 'POST',
            headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' },
          },
          (res) => resolve(res.statusCode ?? 0),
        );
        req.on('error', (error) => {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ECONNRESET' || code === 'EPIPE') {
            resolve(413); // 服务端提前拒绝导致写端重置：与 413 同义
            return;
          }
          reject(error);
        });
        // 边写边被拒：写满 8MB 即止（服务端 1KB 就拒）
        const chunk = Buffer.alloc(512 * 1024, 0x20);
        let sent = 0;
        const pump = (): void => {
          if (sent >= 8 * 1024 * 1024) {
            req.end();
            return;
          }
          const ok = req.write(chunk);
          sent += chunk.length;
          if (!ok) {
            req.once('drain', pump);
            return;
          }
          setImmediate(pump);
        };
        try {
          pump();
        } catch {
          /* 连接已被关闭 */
        }
      });
      expect(status, 'chunked 超限也必须 413').toBe(413);
    } finally {
      app.close();
    }
  });

  test('正常大小的请求不受影响（守卫不误伤）', async () => {
    const { app, port } = await start();
    try {
      // 1000 字节以内（上限 1024）→ 不应 413
      const res = await fetch(`http://127.0.0.1:${port}/api/marks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'x'.repeat(200) }),
      });
      expect(res.status, '正常请求不被 413').not.toBe(413);
      expect(res.status).toBeLessThan(500);
      // 服务端仍健康
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(health.status).toBe(200);
    } finally {
      app.close();
    }
  });
});
