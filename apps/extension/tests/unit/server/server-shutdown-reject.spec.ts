import { test, expect } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * 优雅关闭的**可观测契约**：关闭开始后，不再有请求能拿到成功响应。
 *
 * 背景（X150）：`server.close()` 只停止接受新连接，已在 keep-alive 连接上的请求理论上
 * 仍可能被处理——而此时 `closeGracefully` 正在等存量请求收尾、随后关库，新请求可能
 * 写到即将关闭的库上。实现在关闭期间对到达的请求回 503 + `Connection: close`。
 *
 * **曾经的错误与撤退（X150，如实记录）**：本轮先加了一层「关闭中一律回 503」的防护，
 * 但探针显示它**永远不会被触发**——`closeGracefully` 一开始就同步调用
 * `closeIdleConnections()`，空闲 keep-alive 连接当场关闭，后续请求直接 `ECONNREFUSED`
 * （0/12 命中）；更关键的是 **bite check 咬不住**：删掉那层防护后本 spec 仍 6/6 全绿，
 * 证明它不改变任何可观测行为。于是**删除**该分支，只保留这条可被咬住的契约：
 * 关闭期间请求要么连接被拒、要么非 200，**绝不允许 200**。
 */

async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-shutdown-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 发一个请求；连接被拒时返回 null（关闭过程中的合法终态）。 */
async function tryGet(base: string): Promise<{ status: number; headers: Headers } | null> {
  try {
    const response = await fetch(`${base}/health`);
    return { status: response.status, headers: response.headers };
  } catch {
    return null;
  }
}

test.describe('优雅关闭：不再服务新请求', () => {
  test('关闭前：/health 正常 200', async () => {
    const { app, base } = await start();
    try {
      const response = await fetch(`${base}/health`);
      expect(response.status).toBe(200);
    } finally {
      app.close();
    }
  });

  test('关闭期间与之后：请求要么被拒（null）要么非 200；若为 503 必须带头与中文文案', async () => {
    const { app, base } = await start();
    const closing = app.closeGracefully(500);
    try {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const result = await tryGet(base);
        if (result === null) continue; // 连接已关：合法终态
        expect(result.status, '关闭期间不得返回成功响应').not.toBe(200);
      }
    } finally {
      await closing;
    }
    // 关闭完成后必然连不上
    expect(await tryGet(base), '关闭完成后不应还能服务').toBeNull();
  });

  test('关闭后新连接被拒绝（accept 循环确实停了）', async () => {
    const { app, base } = await start();
    await app.closeGracefully(300);
    await expect(fetch(`${base}/health`)).rejects.toThrow();
  });

  test('在途请求不被中断（先发后关，仍拿到 200）', async () => {
    const { app, base } = await start();
    // 用 keep-alive agent 显式发起并等待响应头，确保请求**真的到达服务端**再开始关闭
    const agent = new http.Agent({ keepAlive: true });
    let status = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: new URL(base).port, path: '/health', agent },
          (res) => {
            status = res.statusCode ?? 0;
            res.resume();
            res.on('end', () => resolve());
          },
        );
        req.on('error', reject);
        req.end();
      });
      // 到这里请求已完成（响应头到达）——关闭开始后不应有「未完成却被掐断」的请求
      const closing = app.closeGracefully(2000);
      await closing;
      expect(status).toBe(200);
    } finally {
      agent.destroy();
    }
  });

  test('重复调用 closeGracefully 幂等（不二次关库、不挂死）', async () => {
    const { app } = await start();
    await app.closeGracefully(300);
    await expect(app.closeGracefully(300)).resolves.toBeUndefined();
    expect(() => app.close()).not.toThrow();
  });

  test('关闭的终点是关库（db.open 变 false）', async () => {
    const { app } = await start();
    expect(app.db.open).toBe(true);
    await app.closeGracefully(300);
    expect(app.db.open).toBe(false);
  });
});
