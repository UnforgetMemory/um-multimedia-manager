import { test, expect } from '@playwright/test';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { start, shutdown, postIngest, entry } from '../../helpers/server-api-fixtures';
import { checkRequestHost, normalizeHostname } from '@umm/server/http-host';

/**
 * Host 白名单：本地无鉴权 server 的浏览器侧边界。
 *
 * 只靠 Content-Type 挡不住 DNS rebinding：攻击者域名解析到 127.0.0.1 后，
 * 浏览器认为请求同源，Host 是攻击者域名且可带 JSON。这里验证意外 Host 一律 403，
 * 且拒绝发生在读 body / 落库之前。
 */

interface RawResponse {
  status: number;
  body: string;
}

/** 用 node:http 发请求，可覆盖（或彻底省略）Host 头。 */
function requestWithHost(
  base: string,
  options: { method: string; path: string; host?: string; body?: string },
): Promise<RawResponse> {
  const target = new URL(base);
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (options.host !== undefined) headers.host = options.host;
    const req = httpRequest(
      {
        host: target.hostname,
        port: target.port,
        method: options.method,
        path: options.path,
        headers,
        // Host 缺席的场景必须关掉自动补头
        setHost: options.host !== undefined,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on('error', reject);
    req.end(options.body);
  });
}

/** 原始 socket：用于发送重复/空 Host 这类客户端库会「纠正」的畸形请求。 */
function rawHttp(base: string, requestText: string): Promise<string> {
  const target = new URL(base);
  return new Promise((resolve, reject) => {
    const socket = connect({ host: target.hostname, port: Number(target.port) }, () => {
      socket.write(requestText);
    });
    let data = '';
    socket.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
    });
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
    socket.setTimeout(5000, () => {
      socket.destroy();
      resolve(data);
    });
  });
}

test.describe('Host 白名单（本地服务）', () => {
  test('回环别名与代理端口可用：GET/POST 均不受影响', async () => {
    const { app, base } = await start();
    try {
      expect((await fetch(`${base}/health`)).status, '默认 127.0.0.1:port').toBe(200);

      for (const host of ['localhost:5180', '127.0.0.1', '[::1]:8787', 'LOCALHOST:8787']) {
        const res = await requestWithHost(base, { method: 'GET', path: '/health', host });
        expect(res.status, host).toBe(200);
      }

      const posted = await requestWithHost(base, {
        method: 'POST',
        path: '/api/ingest/records',
        host: 'localhost:5180', // Vite dev 代理 changeOrigin:false 的形态
        body: JSON.stringify({ store: 'douban_records', entries: [entry('movie::1')] }),
      });
      expect(posted.status, posted.body).toBe(200);
    } finally {
      shutdown(app);
    }
  });

  test('外域 Host 的 sync 清空请求被 403，且记录不变', async () => {
    const { app, base } = await start();
    try {
      await postIngest(base, { store: 'douban_records', entries: [entry('movie::1')] });

      const forged = await requestWithHost(base, {
        method: 'POST',
        path: '/api/ingest/records',
        host: 'rebind.example:8787',
        body: JSON.stringify({ store: 'douban_records', mode: 'sync', entries: [] }),
      });
      expect(forged.status, forged.body).toBe(403);
      expect(forged.body).toContain('Host not allowed');

      const list = await fetch(`${base}/api/records?store=douban_movie`);
      expect((await list.json()) as { total: number }, '拒绝必须发生在落库之前').toMatchObject({
        total: 1,
      });
    } finally {
      shutdown(app);
    }
  });

  test('后缀伪装、畸形端口、缺失/重复/空 Host 一律拒绝', async () => {
    const { app, base } = await start();
    try {
      for (const host of [
        'localhost.evil.example',
        '127.0.0.1.evil.example',
        'evil.example:not-a-port',
        '::1:8787',
      ]) {
        const res = await requestWithHost(base, { method: 'GET', path: '/health', host });
        expect(res.status, host).toBe(403);
      }

      // 完全没有 Host：HTTP/1.1 客户端库默认会补，必须显式关闭。
      // Node 的 HTTP parser 可能先以 400 拒绝缺失 Host（早于应用层）；两种都算拒绝。
      const missing = await requestWithHost(base, { method: 'GET', path: '/health' });
      expect([400, 403], missing.body).toContain(missing.status);

      // 重复 Host：头混淆必须拒绝（客户端库会合并，走原始 socket）
      const duplicated = await rawHttp(
        base,
        'GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n',
      );
      expect(duplicated).toMatch(/^HTTP\/1\.1 403/);
      expect(duplicated).toContain('duplicate Host');

      // 空 Host：不是合法主机名
      const empty = await rawHttp(
        base,
        'GET /health HTTP/1.1\r\nHost:\r\nConnection: close\r\n\r\n',
      );
      expect(empty).toMatch(/^HTTP\/1\.1 403/);
      expect(empty).toContain('malformed Host');
    } finally {
      shutdown(app);
    }
  });

  test('单元：Host 解析与策略边界', () => {
    expect(normalizeHostname('[::1]:8787')).toBe('::1');
    expect(normalizeHostname('LOCALHOST:5180')).toBe('localhost');
    expect(normalizeHostname('example.com')).toBe('example.com');
    expect(normalizeHostname('127.0.0.1:0')).toBeNull();
    expect(normalizeHostname('a b')).toBeNull();
    expect(normalizeHostname('::1')).toBeNull();
    expect(normalizeHostname('user@example.com')).toBeNull();

    const base = { configuredHost: '127.0.0.1' };
    expect(checkRequestHost(['localhost:5180'], base).allowed).toBe(true);
    expect(checkRequestHost(['[::1]:8787'], base).allowed).toBe(true);
    expect(checkRequestHost(['evil.example'], base).allowed).toBe(false);
    expect(checkRequestHost([], base)).toMatchObject({
      allowed: false,
      reason: 'missing Host header',
    });
    expect(checkRequestHost(['a', 'b'], base)).toMatchObject({
      allowed: false,
      reason: 'duplicate Host headers',
    });

    // 显式绑定非回环地址：只有该地址与回环别名可用；通配绑定不能当主机名
    expect(checkRequestHost(['192.168.1.5:8787'], { configuredHost: '192.168.1.5' }).allowed).toBe(
      true,
    );
    expect(checkRequestHost(['192.168.1.6:8787'], { configuredHost: '192.168.1.5' }).allowed).toBe(
      false,
    );
    expect(checkRequestHost(['192.168.1.5'], { configuredHost: '0.0.0.0' }).allowed).toBe(false);
  });
});
