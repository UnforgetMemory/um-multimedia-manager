import { test, expect } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * ingest 的**跳过原因**（X154）。
 *
 * 背景（X153 引出）：响应原先只有 `skipped: N`，调用方无法区分
 * - `no-kind`：link 无法派生 kind（多半缺 `storeKey`）——**数据要修，重试无用**；
 * - `dangling-link`：link 指向的主体已不存在（脏数据）——需人工排查；
 * - `cas-exhausted`：并发抢写重试耗尽——**可重试**。
 *
 * 三者处置动作完全不同，所以要按原因聚合暴露，而不是只给总数。
 */

async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-skip-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

async function ingest(
  base: string,
  entries: unknown[],
): Promise<{ created: number; skipped: number; skippedReasons?: Record<string, number> }> {
  const response = await fetch(`${base}/api/ingest/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ origin: 'test-batch', entries }),
  });
  expect(response.status, 'ingest 应 200（跳过是合并语义，不是错误）').toBe(200);
  return (await response.json()) as {
    created: number;
    skipped: number;
    skippedReasons?: Record<string, number>;
  };
}

test.describe('ingest 跳过原因聚合', () => {
  test('缺 storeKey ⇒ no-kind（且不出现空的原因表）', async () => {
    const { app, base } = await start();
    try {
      const result = await ingest(base, [
        {
          link: { platform: 'tmdb', providerId: 'no-store-key', store: 'movie' },
          fields: { title: '缺 storeKey' },
          updatedAt: '2026-11-17T00:00:00.000Z',
        },
      ]);
      expect(result.skipped).toBe(1);
      expect(result.skippedReasons, '必须给出原因').toEqual({ 'no-kind': 1 });
      expect(result.created).toBe(0);
    } finally {
      app.close();
    }
  });

  test('成功条目不带 skippedReasons（只在真有跳过时出现）', async () => {
    const { app, base } = await start();
    try {
      const result = await ingest(base, [
        {
          link: {
            platform: 'tmdb',
            providerId: 'ok-1',
            store: 'movie::ok-1',
            storeKey: 'movie::ok-1',
          },
          fields: { title: '正常一条' },
          updatedAt: '2026-11-17T00:00:00.000Z',
        },
      ]);
      expect(result.created).toBe(1);
      expect(result.skipped).toBe(0);
      expect(result.skippedReasons, '无跳过时字段应缺席').toBeUndefined();
    } finally {
      app.close();
    }
  });

  test('混合批次：原因按类聚合并计数', async () => {
    const { app, base } = await start();
    try {
      const result = await ingest(base, [
        // 两条缺 storeKey ⇒ no-kind ×2
        {
          link: { platform: 'tmdb', providerId: 'bad-1', store: 'movie' },
          fields: { title: '缺键 1' },
          updatedAt: '2026-11-17T00:00:00.000Z',
        },
        {
          link: { platform: 'tmdb', providerId: 'bad-2', store: 'movie' },
          fields: { title: '缺键 2' },
          updatedAt: '2026-11-17T00:00:00.000Z',
        },
        // 一条正常 ⇒ created
        {
          link: { platform: 'tmdb', providerId: 'good-1', storeKey: 'movie::good-1' },
          fields: { title: '正常' },
          updatedAt: '2026-11-17T00:00:00.000Z',
        },
      ]);
      expect(result.created).toBe(1);
      expect(result.skipped).toBe(2);
      expect(result.skippedReasons).toEqual({ 'no-kind': 2 });
    } finally {
      app.close();
    }
  });

  test('重放同一批：第二次是 unchanged（不是 created，也不是 skipped）', async () => {
    const { app, base } = await start();
    try {
      const entry = {
        link: { platform: 'tmdb', providerId: 'replay-1', storeKey: 'movie::replay-1' },
        fields: { title: '重放' },
        updatedAt: '2026-11-17T00:00:00.000Z',
      };
      const first = await ingest(base, [entry]);
      expect(first.created).toBe(1);
      const second = await ingest(base, [entry]);
      expect(second.skipped, '重放不是跳过').toBe(0);
      expect(second.skippedReasons).toBeUndefined();
    } finally {
      app.close();
    }
  });
});
