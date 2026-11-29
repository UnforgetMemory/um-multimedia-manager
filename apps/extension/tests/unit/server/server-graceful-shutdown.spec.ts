import { test, expect } from '@playwright/test';
import { createApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { type AddressInfo } from 'node:net';
import { request } from 'node:http';
import os from 'node:os';
import path from 'node:path';

/**
 * 优雅关闭（SIGINT/SIGTERM 路径）：停止接新连接 → 等存量连接结束 → 关库。
 * 关键语义：在途请求的响应**不能被截断**；关闭超时则强制断开；关库后端口不可达。
 */
async function startApp() {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-shutdown-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

test('closeGracefully：等待在途响应写完再关库，之后端口不可达且 close 幂等', async () => {
  const { app, base } = await startApp();
  try {
    const created = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'movie', title: '优雅关闭测试' }),
    });
    expect(created.status).toBe(201);
    const mediaId = ((await created.json()) as { media: { id: string } }).media.id;

    // 建立连接并发出请求后再触发关闭（node:http 确保连接已建立，不是 ECONNREFUSED）
    let markConnected: () => void = () => {};
    const connected = new Promise<void>((resolve) => {
      markConnected = resolve;
    });
    const pending = new Promise<{ status: number; body: string }>((resolve, reject) => {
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
    await connected;

    const startedAt = Date.now();
    const closing = app.closeGracefully(3000);
    const response = await pending;
    expect(response.status, '在途请求必须完整收到响应').toBe(200);
    expect((JSON.parse(response.body) as { media: { title: string } }).media.title).toBe(
      '优雅关闭测试',
    );

    await closing;
    expect(Date.now() - startedAt, '正常关闭不应等到超时').toBeLessThan(3000);
    expect(app.db.open, '关库后连接已关闭').toBe(false);
    await expect(fetch(`${base}/api/media/${mediaId}`)).rejects.toThrow();
    expect(() => app.close(), 'close 幂等').not.toThrow();
  } finally {
    try {
      await app.closeGracefully(1000);
    } catch {
      /* 已关闭 */
    }
  }
});

test('closeGracefully：未 listen 时立即完成；重复调用安全', async () => {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-shutdown-idle-${Math.random().toString(36).slice(2)}`),
  });
  try {
    await app.closeGracefully(1000);
    expect(app.db.open).toBe(false);
    await app.closeGracefully(1000);
    expect(() => app.close()).not.toThrow();
  } finally {
    app.close();
  }
});
