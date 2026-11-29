import { test, expect } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * `/health` 的失败形态必须**可读**。
 *
 * 背景（X152 探针）：`/health` 会真的查两张表（`media_operation` / `mark_operation`），
 * 所以它确实反映数据库状态——但库不可用时的响应是**通用 500**
 * `{"error":"Internal server error"}`。监控只能知道「挂了」，不知道「是数据库挂了」，
 * 而且 500 的语义是「服务端代码出错」，对「依赖不可用」应回 **503**。
 *
 * 修法：`/health` 内部 try/catch，失败回 `503 { ok: false, db: 'error', error: <可操作中文> }`。
 */

async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-health-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

test.describe('/health：正常与数据库不可用', () => {
  test('正常：200 + ok:true + schemaVersion + 幂等登记计数', async () => {
    const { app, base } = await start();
    try {
      const response = await fetch(`${base}/health`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        ok: boolean;
        schemaVersion: number;
        operations: { media: number; marks: number };
      };
      expect(body.ok).toBe(true);
      expect(body.schemaVersion).toBeGreaterThan(0);
      expect(typeof body.operations.media).toBe('number');
      expect(typeof body.operations.marks).toBe('number');
    } finally {
      app.close();
    }
  });

  test('数据库关闭后：503（不是 500）+ db:error + 指向 db:restore 的可操作文案', async () => {
    const { app, base } = await start();
    try {
      // 直接把库关掉，模拟「库不可用」
      app.db.close();
      const response = await fetch(`${base}/health`);
      expect(response.status, '依赖不可用应是 503 而非 500').toBe(503);
      const body = (await response.json()) as { ok?: boolean; db?: string; error?: string };
      expect(body.ok).toBe(false);
      expect(body.db).toBe('error');
      expect(body.error, '文案要指出是数据库').toContain('数据库');
      expect(body.error, '文案要给出可操作的恢复路径').toContain('db:restore');
    } finally {
      app.close();
    }
  });

  test('HEAD /health 也走同一路径（不因只发头而绕过数据库探测）', async () => {
    const { app, base } = await start();
    try {
      const head = await fetch(`${base}/health`, { method: 'HEAD' });
      expect(head.status).toBe(200);
      app.db.close();
      const headAfter = await fetch(`${base}/health`, { method: 'HEAD' });
      expect(headAfter.status, 'HEAD 也要如实反映 503').toBe(503);
    } finally {
      app.close();
    }
  });

  test('其他接口在库关闭后仍是 500（不把 503 语义扩散到全局）', async () => {
    const { app, base } = await start();
    try {
      app.db.close();
      const response = await fetch(`${base}/api/media`);
      expect(response.status, '普通接口失败仍是 500（内部错误语义）').toBe(500);
    } finally {
      app.close();
    }
  });
});
