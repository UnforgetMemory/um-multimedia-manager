import { test, expect } from '@playwright/test';
import net from 'node:net';
import { createServer } from 'node:http';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { applyHttpTimeouts, DEFAULT_TIMEOUTS } from '@umm/server/http-timeouts';

/**
 * 连接超时护栏。
 *
 * 发现路径：用裸 TCP 探针打畸形请求时注意到——半包请求（声明 Content-Length 但
 * 永不发完）在探针超时（1.5s）内**没有任何响应、连接也不断**。查配置发现
 * `createServer()` 全用 Node 默认值：`requestTimeout` **300 秒**。
 *
 * 回环可达 + 无鉴权的本地服务，「同机任意进程」都能靠半包请求堆连接：
 * 每个连接白占 5 分钟、占一个 socket + 一份内存。这是真实（虽然低危）的资源耗尽面。
 */
async function start(): Promise<{ app: ServerApp; port: number }> {
  const app = createApp({
    // 展开默认值再覆盖：ServerConfig 新增字段时不必逐个改这里（少一处脆弱的清单副本）
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-timeout-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, port: address.port };
}

test.describe('applyHttpTimeouts（纯函数）', () => {
  test('默认值收紧到本地服务量级，且 headers ≤ request', () => {
    const fake = {
      headersTimeout: 60_000,
      requestTimeout: 300_000,
      keepAliveTimeout: 5_000,
      timeout: 0,
    };
    const applied = applyHttpTimeouts(fake);
    expect(applied.headersTimeoutMs).toBe(DEFAULT_TIMEOUTS.headersTimeoutMs);
    expect(applied.requestTimeoutMs).toBe(DEFAULT_TIMEOUTS.requestTimeoutMs);
    expect(applied.headersTimeoutMs).toBeLessThanOrEqual(applied.requestTimeoutMs);
    expect(fake.headersTimeout).toBe(DEFAULT_TIMEOUTS.headersTimeoutMs);
    expect(fake.requestTimeout).toBe(DEFAULT_TIMEOUTS.requestTimeoutMs);
    expect(fake.keepAliveTimeout).toBe(DEFAULT_TIMEOUTS.keepAliveTimeoutMs);
    // timeout=0：由 headers/requestTimeout 控制，避免 body 读一半被掐
    expect(fake.timeout).toBe(0);
  });

  test('默认值远小于 Node 默认（300s 半包占用是真实耗尽面）', () => {
    expect(DEFAULT_TIMEOUTS.requestTimeoutMs).toBeLessThan(300_000);
    expect(DEFAULT_TIMEOUTS.requestTimeoutMs).toBeLessThanOrEqual(30_000);
    expect(DEFAULT_TIMEOUTS.headersTimeoutMs).toBeLessThanOrEqual(10_000);
  });

  test('可覆盖；headers > request 时自动抬升 request（Node 会抛 RangeError）', () => {
    const fake = { headersTimeout: 0, requestTimeout: 0, keepAliveTimeout: 0, timeout: 0 };
    const applied = applyHttpTimeouts(fake, {
      headersTimeoutMs: 20_000,
      requestTimeoutMs: 5_000,
      keepAliveTimeoutMs: 1_000,
    });
    expect(applied.requestTimeoutMs, 'request 被抬到 headers 之上').toBe(20_000);
    expect(fake.requestTimeout).toBe(20_000);
    expect(fake.headersTimeout).toBe(20_000);
  });
});

test.describe('server 实际生效值', () => {
  test('创建后 server 上的超时已是收紧值（不是 Node 默认 300s）', async () => {
    const { app } = await start();
    try {
      expect(app.timeouts).toEqual(DEFAULT_TIMEOUTS);
      expect(app.server.requestTimeout).toBe(DEFAULT_TIMEOUTS.requestTimeoutMs);
      expect(app.server.headersTimeout).toBe(DEFAULT_TIMEOUTS.headersTimeoutMs);
      expect(app.server.keepAliveTimeout).toBe(DEFAULT_TIMEOUTS.keepAliveTimeoutMs);
      expect(app.server.requestTimeout, '不再是 300s 默认').not.toBe(300_000);
    } finally {
      await app.close();
    }
  });

  test('机制验证：收紧 requestTimeout 后，半包请求会被断开', async () => {
    // 用「裸 http server + 我们的 applyHttpTimeouts」隔离验证机制本身：
    // 应用层那条链路（readJsonBody 的 for-await 与 node 超时的交互）不适合断言精确时机。
    const server = createServer((_req, res) => {
      res.end('ok');
    });
    applyHttpTimeouts(server, { headersTimeoutMs: 800, requestTimeoutMs: 1_200 });
    await listenFetchSafe(server);
    const port = (server.address() as AddressInfo).port;

    try {
      const elapsed = await new Promise<number>((resolve, reject) => {
        const startedAt = Date.now();
        const socket = net.connect(port, '127.0.0.1');
        let settled = false;
        const done = (): void => {
          if (settled) return;
          settled = true;
          socket.destroy();
          resolve(Date.now() - startedAt);
        };
        socket.on('close', done);
        socket.on('error', done);
        socket.on('data', () => {
          /* 必须消费数据，否则 408 写不出去、连接不会关闭 */
        });
        // 声明 100 字节 body，只发 3 字节（真正的半包）
        socket.write(
          'POST /api/media HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{"a',
        );
        setTimeout(() => reject(new Error('连接未被断开（超时护栏失效）')), 20_000).unref();
      });
      expect(elapsed, '在 requestTimeout 附近断开').toBeLessThan(15_000);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
