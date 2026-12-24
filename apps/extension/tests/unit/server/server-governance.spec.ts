import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG, type ServerConfig } from '@umm/server/config';

/**
 * 接入层治理护栏（ADR-118 D6）：
 * - 可选 service token 只保护写方法（GET/HEAD/OPTIONS 保持只读开放）；
 * - 可选内存滑动窗口限流，超限 429 + retry-after；
 * - 安全响应头在正常响应上同样存在（不只在静态资源分支）。
 *
 * 默认（未配置 env）时两者关闭、行为与改造前一致——同一文件里用对照组钉住。
 */

async function startWith(over: Partial<ServerConfig>): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-gov-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
    ...over,
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

const jsonPost = (base: string, url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

test.describe('@umm/server 治理护栏（service token / rate limit / 安全头）', () => {
  test('service token：读方法开放，写方法无/错 token 401，正确 token 放行', async () => {
    const { app, base } = await startWith({ serviceToken: 's3cret' });
    try {
      // 读方法不拦
      expect((await fetch(`${base}/api/marks`)).status).toBe(200);
      expect((await fetch(`${base}/health`)).status).toBe(200);
      expect((await fetch(`${base}/api/marks`, { method: 'HEAD' })).status).toBe(200);

      // 写方法：缺 token / 错 token 都是 401（且不落库）
      expect((await jsonPost(base, '/api/marks', { name: '无令牌' })).status).toBe(401);
      expect(
        (await jsonPost(base, '/api/marks', { name: '错令牌' }, { 'x-umm-token': 'wrong' })).status,
      ).toBe(401);
      expect(
        ((await (await fetch(`${base}/api/marks`)).json()) as { marks: unknown[] }).marks,
      ).toEqual([]);

      // 正确 token 放行
      const created = await jsonPost(
        base,
        '/api/marks',
        { name: '有令牌' },
        { 'x-umm-token': 's3cret' },
      );
      expect(created.status).toBe(201);
      expect(
        ((await (await fetch(`${base}/api/marks`)).json()) as { marks: unknown[] }).marks,
      ).toHaveLength(1);
    } finally {
      app.close();
    }
  });

  test('service token 未配置：写方法保持本地开放（默认行为等价改造前）', async () => {
    const { app, base } = await startWith({ serviceToken: undefined });
    try {
      expect((await jsonPost(base, '/api/marks', { name: '本地开放' })).status).toBe(201);
    } finally {
      app.close();
    }
  });

  test('rate limit：窗口内第 N+1 次 429 + retry-after（默认关闭时不受限）', async () => {
    const limited = await startWith({ rateLimitMax: 2 });
    try {
      expect((await fetch(`${limited.base}/health`)).status).toBe(200);
      expect((await fetch(`${limited.base}/health`)).status).toBe(200);
      const third = await fetch(`${limited.base}/health`);
      expect(third.status).toBe(429);
      expect(third.headers.get('retry-after')).toBe('60');
      expect(await third.json()).toEqual({ error: 'Too many requests' });
    } finally {
      limited.app.close();
    }

    const open = await startWith({ rateLimitMax: 0 });
    try {
      for (let index = 0; index < 5; index += 1) {
        expect((await fetch(`${open.base}/health`)).status).toBe(200);
      }
    } finally {
      open.app.close();
    }
  });

  test('安全响应头：正常 JSON 响应同样带 nosniff / no-referrer / DENY', async () => {
    const { app, base } = await startWith({});
    try {
      const response = await fetch(`${base}/health`);
      expect(response.status).toBe(200);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
    } finally {
      app.close();
    }
  });
});
