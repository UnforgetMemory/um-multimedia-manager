import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * 分页与寻址参数的边界。
 *
 * 发现路径：用探针穷举 query 组合。行为**全部正确**，但此前几乎没有测试覆盖
 * （`offset` 在 server-api 里一次都没出现）。这些是分页 UI 与「加载更多」的底座：
 * - `offset` 越界必须返回**空页但正确 total**（前端据此判断「没有更多」）；
 * - `limit` 的 0/负数/201/小数必须 400（否则会静默截断或返回全库）；
 * - 超大 offset（1e12）不能变慢或溢出；
 * - `sort`/`kind` 非法值必须 400 而非静默用默认排序；
 * - records 线的 `store` 必须挡住路径穿越与大写/超长名。
 */
async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-page-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

interface MediaListBody {
  entries: Array<{ media: { id: string } }>;
  total: number;
}

test.describe('media 分页边界', () => {
  test('offset 越界：空页 + 正确 total（前端据此判断没有更多）', async () => {
    const { app, base } = await start();
    try {
      for (let index = 0; index < 5; index += 1) {
        await fetch(`${base}/api/media`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'movie', title: `电影 ${index}` }),
        });
      }

      const atEnd = await fetch(`${base}/api/media?limit=1&offset=5`);
      expect(atEnd.status).toBe(200);
      const atEndBody = (await atEnd.json()) as MediaListBody;
      expect(atEndBody.entries, '正好越过末尾 → 空页').toEqual([]);
      expect(atEndBody.total, 'total 仍是总数').toBe(5);

      for (const offset of [999, 100_000, 999_999_999_999]) {
        const res = await fetch(`${base}/api/media?limit=200&offset=${offset}`);
        expect(res.status, `offset=${offset} 不应报错`).toBe(200);
        const body = (await res.json()) as MediaListBody;
        expect(body.entries).toEqual([]);
        expect(body.total).toBe(5);
      }
    } finally {
      await app.close();
    }
  });

  test('limit 非法值 → 400（0 / 负数 / 201 / 小数）', async () => {
    const { app, base } = await start();
    try {
      for (const limit of ['0', '-1', '201', '1.5']) {
        const res = await fetch(`${base}/api/media?limit=${limit}`);
        expect(res.status, `limit=${limit}`).toBe(400);
      }
      // 边界本身合法
      for (const limit of ['1', '200']) {
        const res = await fetch(`${base}/api/media?limit=${limit}`);
        expect(res.status, `limit=${limit}`).toBe(200);
      }
    } finally {
      await app.close();
    }
  });

  test('offset 负数 → 400', async () => {
    const { app, base } = await start();
    try {
      expect((await fetch(`${base}/api/media?offset=-1`)).status).toBe(400);
      expect((await fetch(`${base}/api/media?offset=0`)).status).toBe(200);
    } finally {
      await app.close();
    }
  });

  test('sort / kind 非法值 → 400（不静默回落默认）', async () => {
    const { app, base } = await start();
    try {
      for (const query of ['sort=invalid', 'sort=', 'kind=invalid', 'kind=']) {
        const res = await fetch(`${base}/api/media?${query}`);
        expect(res.status, query).toBe(400);
      }
    } finally {
      await app.close();
    }
  });

  test('markIds 空串视为不过滤（不报错）', async () => {
    const { app, base } = await start();
    try {
      await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'movie', title: '唯一' }),
      });
      const res = await fetch(`${base}/api/media?markIds=`);
      expect(res.status).toBe(200);
      expect(((await res.json()) as MediaListBody).total).toBe(1);
    } finally {
      await app.close();
    }
  });
});

test.describe('records 寻址边界', () => {
  test('store 名：存在的表返回 200；不存在返回空页；非法名 400', async () => {
    const { app, base } = await start();
    try {
      // 不存在但合法的表名 → 空页（不是 404：镜像里还没有该类型数据）
      const missing = await fetch(`${base}/api/records?store=nonexistent_table`);
      expect(missing.status).toBe(200);
      expect(((await missing.json()) as { total: number }).total).toBe(0);

      // 路径穿越 / 大写 / 超长 → 400（表名不可参数化，必须白名单校验）
      for (const store of ['../../etc/passwd', 'UPPER_CASE', 'a'.repeat(70)]) {
        const res = await fetch(`${base}/api/records?store=${encodeURIComponent(store)}`);
        expect(res.status, store.slice(0, 20)).toBe(400);
      }
    } finally {
      await app.close();
    }
  });

  test('records 的 limit=0 → 400（与 media 线同口径）', async () => {
    const { app, base } = await start();
    try {
      expect((await fetch(`${base}/api/records?store=douban_movie&limit=0`)).status).toBe(400);
    } finally {
      await app.close();
    }
  });
});
