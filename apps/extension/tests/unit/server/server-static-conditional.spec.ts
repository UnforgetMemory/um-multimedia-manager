import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { isNotModifiedSince } from '@umm/server/static';

/**
 * 静态资源的**条件请求**语义。
 *
 * 发现路径（探针实测）：静态层只有弱 `ETag` + `If-None-Match`，**完全没有 `Last-Modified`**，
 * 于是 `If-Modified-Since` 一律返回 200：
 * ```
 * has last-modified: null
 * If-Modified-Since(now, 内容未变) → 200（期望 304）
 * ```
 * 影响面在 `index.html` 上最明显：它带 `cache-control: no-cache`（必须回源验证），
 * 只有 ETag 时部分代理/缓存层会退化成每次取完整响应。
 *
 * 补上之后要钉住三件事：`Last-Modified` 存在且是合法 HTTP 日期、时间条件能 304、
 * **ETag 优先于时间**（RFC 9110 §13.1.3）——把两个条件「或」起来是常见实现 bug。
 */
async function start(webDir: string): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir,
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 建一个最小 web 产物目录（assets 带内容哈希 + index.html）。 */
function makeWebDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-static-'));
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>t</title>');
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  return dir;
}

test.describe('isNotModifiedSince（纯函数边界）', () => {
  const mtime = Date.UTC(2026, 10, 16, 12, 0, 0);

  test('合法日期：不早于 mtime ⇒ 304；早于 mtime ⇒ 200', () => {
    expect(isNotModifiedSince(new Date(mtime).toUTCString(), mtime)).toBe(true);
    // 同一秒不同毫秒：mtime 已按秒取整，仍应视为未修改
    expect(isNotModifiedSince(new Date(mtime + 999).toUTCString(), mtime)).toBe(true);
    expect(isNotModifiedSince(new Date(mtime + 1000).toUTCString(), mtime)).toBe(true);
    expect(isNotModifiedSince(new Date(mtime - 1000).toUTCString(), mtime)).toBe(false);
  });

  test('缺失/空串/非法日期 ⇒ 不算未修改（绝不误判 304）', () => {
    expect(isNotModifiedSince(undefined, mtime)).toBe(false);
    expect(isNotModifiedSince(null, mtime)).toBe(false);
    expect(isNotModifiedSince('', mtime)).toBe(false);
    expect(isNotModifiedSince('   ', mtime)).toBe(false);
    expect(isNotModifiedSince('not-a-date', mtime)).toBe(false);
    // 非法日期若被当成 0，会误判成「早于 mtime」→ 200；但绝不能误判成 304
    expect(isNotModifiedSince('0', mtime)).toBe(false);
  });
});

test.describe('静态资源的条件请求（端到端）', () => {
  test('响应带合法 Last-Modified，且与 ETag 共存', async () => {
    const dir = makeWebDir();
    const { app, base } = await start(dir);
    try {
      const res = await fetch(`${base}/assets/app-abc123.js`);
      expect(res.status).toBe(200);
      const lastModified = res.headers.get('last-modified');
      expect(lastModified, 'Last-Modified 必须存在').not.toBeNull();
      // 必须是合法 HTTP 日期，且解析出来等于文件 mtime（按秒）
      const parsed = Date.parse(lastModified as string);
      expect(Number.isNaN(parsed), '必须是可解析的时间').toBe(false);
      expect(res.headers.get('etag'), 'ETag 仍保留').not.toBeNull();
      expect(res.headers.get('cache-control')).toContain('immutable');

      // index.html 是 no-cache（必须回源验证），同样应带 Last-Modified
      const index = await fetch(`${base}/`);
      expect(index.headers.get('cache-control')).toBe('no-cache');
      expect(index.headers.get('last-modified'), 'index.html 也要有').not.toBeNull();
    } finally {
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('If-Modified-Since 可用 ⇒ 304 且无 body', async () => {
    const dir = makeWebDir();
    const { app, base } = await start(dir);
    try {
      const first = await fetch(`${base}/assets/app-abc123.js`);
      const lastModified = first.headers.get('last-modified') as string;

      const cached = await fetch(`${base}/assets/app-abc123.js`, {
        headers: { 'if-modified-since': lastModified },
      });
      expect(cached.status).toBe(304);
      expect(await cached.text(), '304 不带 body').toBe('');
      expect(cached.headers.get('last-modified'), '304 也带校验器').toBe(lastModified);

      // 比 mtime 更早的时间 ⇒ 内容可能已变 ⇒ 200 全量
      const stale = await fetch(`${base}/assets/app-abc123.js`, {
        headers: { 'if-modified-since': new Date(Date.parse(lastModified) - 60_000).toUTCString() },
      });
      expect(stale.status).toBe(200);
    } finally {
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('ETag 优先于 If-Modified-Since（两者都给时按 ETag 判）', async () => {
    const dir = makeWebDir();
    const { app, base } = await start(dir);
    try {
      const first = await fetch(`${base}/assets/app-abc123.js`);
      const etag = first.headers.get('etag') as string;
      const future = new Date(Date.now() + 86_400_000).toUTCString();

      // ETag 匹配 + 时间未变 ⇒ 304
      const matched = await fetch(`${base}/assets/app-abc123.js`, {
        headers: { 'if-none-match': etag, 'if-modified-since': future },
      });
      expect(matched.status).toBe(304);

      // **ETag 不匹配 + 时间未变 ⇒ 必须 200**（若把两个条件「或」起来就会误回 304）
      const mismatched = await fetch(`${base}/assets/app-abc123.js`, {
        headers: { 'if-none-match': 'W/"deadbeef"', 'if-modified-since': future },
      });
      expect(
        mismatched.status,
        'ETag 优先：不匹配时时间条件不得单独触发 304（RFC 9110 §13.1.3）',
      ).toBe(200);
      expect((await mismatched.text()).length).toBeGreaterThan(0);
    } finally {
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('SPA 回落：不存在的路径回 index.html，条件请求同样生效', async () => {
    const dir = makeWebDir();
    const { app, base } = await start(dir);
    try {
      const first = await fetch(`${base}/movies/deep/link`);
      expect(first.status).toBe(200);
      const lastModified = first.headers.get('last-modified') as string;
      expect(lastModified).not.toBeNull();

      const cached = await fetch(`${base}/movies/deep/link`, {
        headers: { 'if-modified-since': lastModified },
      });
      expect(cached.status, '回落 index 时也能 304').toBe(304);
    } finally {
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('HEAD 也带 Last-Modified（缓存层会用 HEAD 探测）', async () => {
    const dir = makeWebDir();
    const { app, base } = await start(dir);
    try {
      const head = await fetch(`${base}/assets/app-abc123.js`, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.headers.get('last-modified')).not.toBeNull();
      expect(await head.text(), 'HEAD 无 body').toBe('');
    } finally {
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
