import { test, expect } from '@playwright/test';
import { createApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { type AddressInfo } from 'node:net';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';

/**
 * 优雅关闭的两条险路（§81 自省遗留）：
 * 1) **并发在途请求**：多个连接同时进行时触发关闭，全部响应必须完整；
 * 2) **超时强制断开**：有连接迟迟写不完（客户端只发部分 body），
 *    closeGracefully 到点必须强行断开并关库，而不是永久挂起。
 */
async function startApp() {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-drain-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

test('closeGracefully：20 个并发在途请求全部完整返回后才关库', async () => {
  const { app, base } = await startApp();
  try {
    const created = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'movie', title: '并发排空' }),
    });
    expect(created.status).toBe(201);
    const mediaId = ((await created.json()) as { media: { id: string } }).media.id;

    // 每个请求都在「连接已建立」后才算挂起，确保它们是真正的在途连接
    const pendings = Array.from({ length: 20 }, () => {
      let markConnected: () => void = () => {};
      const connected = new Promise<void>((resolve) => {
        markConnected = resolve;
      });
      const done = new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(`${base}/api/media/${mediaId}`, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            body += chunk;
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        });
        req.on('socket', (socket) => {
          if (socket.connecting) socket.once('connect', markConnected);
          else markConnected();
        });
        req.on('error', reject);
        req.end();
      });
      return { connected, done };
    });
    await Promise.all(pendings.map((item) => item.connected));

    const closing = app.closeGracefully(5000);
    const responses = await Promise.all(pendings.map((item) => item.done));
    expect(responses.map((res) => res.status)).toEqual(Array.from({ length: 20 }, () => 200));
    for (const res of responses) {
      expect((JSON.parse(res.body) as { media: { title: string } }).media.title).toBe('并发排空');
    }

    await closing;
    expect(app.db.open).toBe(false);
    await expect(fetch(`${base}/api/media/${mediaId}`)).rejects.toThrow();
  } finally {
    try {
      await app.closeGracefully(1000);
    } catch {
      /* 已关闭 */
    }
  }
});

test('closeGracefully：写不完的连接在超时后被强制断开，不永久挂起', async () => {
  const { app, base } = await startApp();
  try {
    // 只发 headers + 一半 body：server 的 readJsonBody 会一直等剩余字节
    let markConnected: () => void = () => {};
    const connected = new Promise<void>((resolve) => {
      markConnected = resolve;
    });
    const stalled = request(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '1000' },
    });
    stalled.on('socket', (socket) => {
      if (socket.connecting) socket.once('connect', markConnected);
      else markConnected();
    });
    stalled.on('error', () => {
      /* 强断时客户端报错属预期 */
    });
    stalled.write('{"kind":"movie","title":"');
    await connected;

    const startedAt = Date.now();
    await app.closeGracefully(250);
    const elapsed = Date.now() - startedAt;
    expect(elapsed, '超时后必须及时返回').toBeGreaterThanOrEqual(200);
    expect(elapsed, '不能无限等待').toBeLessThan(3000);
    expect(app.db.open).toBe(false);

    // 关库后端口不可达
    await expect(fetch(`${base}/health`)).rejects.toThrow();
  } finally {
    try {
      await app.closeGracefully(1000);
    } catch {
      /* 已关闭 */
    }
  }
});
test('客户端中断 body：不记 unhandled、服务端继续正常处理后续请求', async () => {
  const { app, base } = await startApp();
  try {
    // 发一半 body 后客户端主动断开
    await new Promise<void>((resolve) => {
      const req = request(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': '500' },
      });
      req.on('error', () => resolve());
      req.write('{"kind":"movie"');
      setTimeout(() => {
        req.destroy();
        resolve();
      }, 50);
    });

    // 服务端仍健康：后续请求正常
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
    const created = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'movie', title: '中断后仍可用' }),
    });
    expect(created.status).toBe(201);
  } finally {
    await app.closeGracefully(1000);
  }
});
