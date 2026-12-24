/**
 * server API spec 的共享夹具（start/rawGet/各线请求助手）。
 *
 * 单一事实来源供三个 spec 共用：`server-api.spec.ts`（records/health/config）、
 * `server-api-media.spec.ts`（media + marks，ADR-031 W-E / ADR-032 MD-2）。
 * 2026-10-16 拆分的由起：media/marks 端点持续增长，单 spec 触达 600 行
 * 尺寸门禁（size:check）——按「记录镜像线 / media+marks 线」两个关注点拆分，
 * 夹具（start 的 fetch-safe 监听、各线构造助手）只留一份。
 */
import { listenFetchSafe } from './fetch-safe-port';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

export async function start(
  /** 覆盖项：需要**真实文件库**的用例（如完整性检查结果）传入 dbPath。 */
  over: { webDir?: string; dbPath?: string; integrityCheck?: 'off' | 'quick' | 'full' } = {},
): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: over.dbPath ?? ':memory:',
    ...(over.integrityCheck === undefined ? {} : { integrityCheck: over.integrityCheck }),
    // 默认指向不存在目录：静态分支不接管，既有 404 语义与本机 dist 是否存在解耦
    webDir:
      over.webDir ?? path.join(os.tmpdir(), `umm-no-web-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 原样发送 path（绕过 fetch/URL 的规范化，测静态层护栏的真实输入面）。 */
export function rawGet(base: string, rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const target = new URL(base);
    const req = httpRequest(
      { host: target.hostname, port: target.port, path: rawPath, method: 'GET' },
      (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

export const entry = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  record: {
    url: 'https://movie.douban.com/subject/1/',
    status: 0,
    rating: 0,
    updatedAt: '2026-10-09T00:00:00.000Z',
    linkedIds: {},
    ...over,
  },
});

export const postIngest = (base: string, body: unknown) =>
  fetch(`${base}/api/ingest/records`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

// ---- media 线（ADR-031 W-E） ----

export const postMedia = (base: string, body: unknown) =>
  fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const patchMedia = (base: string, id: string, body: unknown) =>
  fetch(`${base}/api/media/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const deleteMedia = (base: string, id: string, expectedVersion: number) =>
  fetch(`${base}/api/media/${encodeURIComponent(id)}?expectedVersion=${expectedVersion}`, {
    method: 'DELETE',
  });

export const putMediaMarks = (base: string, id: string, markIds: readonly string[]) =>
  fetch(`${base}/api/media/${encodeURIComponent(id)}/marks`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markIds }),
  });

// ---- marks 线（ADR-032 MD-2） ----

export const postMark = (base: string, body: unknown) =>
  fetch(`${base}/api/marks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const patchMark = (base: string, id: string, body: unknown) =>
  fetch(`${base}/api/marks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const deleteMark = (base: string, id: string) =>
  fetch(`${base}/api/marks/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** 收尾：关连接 + 关库（每个用例 finally 必调——防端口/句柄泄漏）。 */
export function shutdown(app: ServerApp): void {
  app.server.closeAllConnections();
  app.close();
}
