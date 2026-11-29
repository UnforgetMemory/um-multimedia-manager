import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { contentTypeRejection, isJsonContentType } from '@umm/server/content-type';

/**
 * 写接口的 Content-Type 强制（CSRF 纵深防御）。
 *
 * 本地 server 无鉴权，仅靠回环地址保护；但同机浏览器里的任意网页都能向
 * `http://127.0.0.1:8787` 发**跨站简单请求**（text/plain / form 编码）——这类请求
 * 不触发 CORS 预检，浏览器虽然丢弃响应，**请求却已到达并生效**。而 application/json
 * 不在简单请求白名单 ⇒ 强制 JSON 就把这条路堵死。
 */
async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-no-web-ct-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

const mediaBody = JSON.stringify({ kind: 'movie', title: '跨站写入尝试' });

test.describe('写接口 Content-Type 强制', () => {
  test('isJsonContentType：接受 JSON（含 charset 与 +json），拒绝简单请求类型', () => {
    expect(isJsonContentType('application/json')).toBe(true);
    expect(isJsonContentType('application/json; charset=utf-8')).toBe(true);
    expect(isJsonContentType('APPLICATION/JSON')).toBe(true);
    expect(isJsonContentType(' application/json ; charset=UTF-8 ')).toBe(true);
    expect(isJsonContentType('application/merge-patch+json')).toBe(true);

    // 这三类是「简单请求」body 类型 ⇒ 必须拒绝（否则跨站可无预检写入）
    expect(isJsonContentType('text/plain')).toBe(false);
    expect(isJsonContentType('application/x-www-form-urlencoded')).toBe(false);
    expect(isJsonContentType('multipart/form-data; boundary=xyz')).toBe(false);
    expect(isJsonContentType('text/html')).toBe(false);
    expect(isJsonContentType('')).toBe(false);
    expect(isJsonContentType(undefined)).toBe(false);
  });

  test('415 文案：缺失与不支持分别说明', () => {
    expect(contentTypeRejection(undefined)).toContain('must be application/json');
    expect(contentTypeRejection('text/plain')).toContain('Unsupported Content-Type: text/plain');
    expect(contentTypeRejection('text/plain')).toContain('expected application/json');
  });

  test('media 写入：text/plain 被 415 拒绝且不落库（CSRF 式写入被挡）', async () => {
    const { app, base } = await start();
    try {
      // 恶意页面的典型手法：<form enctype="text/plain"> 或 fetch 指定 text/plain
      const rejected = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: mediaBody,
      });
      expect(rejected.status, 'text/plain 必须 415').toBe(415);
      expect(await rejected.json()).toMatchObject({ error: expect.stringContaining('text/plain') });

      // 证明它没落库：列表仍为空
      const list = await fetch(`${base}/api/media`);
      expect((await list.json()) as { total: number }).toMatchObject({ total: 0 });

      // 同一 body 用正确 header 就能成功 ⇒ 拒绝的原因是 header 而不是 body
      const accepted = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: mediaBody,
      });
      expect(accepted.status).toBe(201);
      const after = await fetch(`${base}/api/media`);
      expect((await after.json()) as { total: number }).toMatchObject({ total: 1 });
    } finally {
      await app.close();
    }
  });

  test('缺少 Content-Type 与 form 编码：全部 415', async () => {
    const { app, base } = await start();
    try {
      for (const headers of [
        {} as Record<string, string>,
        { 'content-type': 'application/x-www-form-urlencoded' },
        { 'content-type': 'multipart/form-data; boundary=x' },
      ]) {
        const res = await fetch(`${base}/api/media`, { method: 'POST', headers, body: mediaBody });
        expect(res.status, JSON.stringify(headers)).toBe(415);
      }
    } finally {
      await app.close();
    }
  });

  test('所有写入口同一道闸门（records / media / marks / 打标 / ingest）', async () => {
    const { app, base } = await start();
    try {
      const endpoints: Array<{ method: string; path: string; body: unknown }> = [
        {
          method: 'POST',
          path: '/api/ingest/records',
          body: { store: 'douban_records', entries: [] },
        },
        { method: 'POST', path: '/api/ingest/media', body: { origin: 'test', entries: [] } },
        { method: 'POST', path: '/api/media', body: { kind: 'movie', title: 'x' } },
        { method: 'PATCH', path: '/api/media/abc', body: { expectedVersion: 0, title: 'x' } },
        { method: 'POST', path: '/api/marks', body: { name: 'x' } },
        { method: 'PATCH', path: '/api/marks/abc', body: { expectedVersion: 0, name: 'y' } },
        { method: 'PUT', path: '/api/media/abc/marks', body: { markIds: [] } },
      ];
      for (const endpoint of endpoints) {
        const res = await fetch(`${base}${endpoint.path}`, {
          method: endpoint.method,
          headers: { 'content-type': 'text/plain' },
          body: JSON.stringify(endpoint.body),
        });
        expect(res.status, `${endpoint.method} ${endpoint.path}`).toBe(415);
      }
    } finally {
      await app.close();
    }
  });

  test('GET 请求不受影响（没有 body，也不需要 Content-Type）', async () => {
    const { app, base } = await start();
    try {
      for (const p of ['/health', '/api/media', '/api/marks', '/api/stores', '/api/server-info']) {
        const res = await fetch(`${base}${p}`);
        expect(res.status, p).toBe(200);
      }
      // GET 带 text/plain header 也不该被拒（读路径不看 Content-Type）
      const withHeader = await fetch(`${base}/api/media`, {
        headers: { 'content-type': 'text/plain' },
      });
      expect(withHeader.status).toBe(200);
    } finally {
      await app.close();
    }
  });

  test('application/merge-patch+json 等 JSON 变体应被接受', async () => {
    const { app, base } = await start();
    try {
      const res = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/merge-patch+json' },
        body: mediaBody,
      });
      expect(res.status, '+json 变体同样不是简单请求').toBe(201);
    } finally {
      await app.close();
    }
  });
});
