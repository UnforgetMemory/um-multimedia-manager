import { test, expect } from '@playwright/test';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { type AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { attachAccessLog, normalizeLogPath, type AccessLogMode } from '@umm/server/access-log';
import { DEFAULT_SERVER_CONFIG, loadConfig } from '@umm/server/config';

/**
 * 访问日志：默认只记「结论性事件」（4xx/5xx + 慢请求），避免单用户本地服务被刷屏；
 * 全量模式用于排障。路径里的 UUID 折叠成 :id（防日志基数爆炸）。
 */
async function runServer(
  mode: AccessLogMode,
  slowMs: number,
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  request: (base: string) => Promise<void>,
): Promise<string[]> {
  const lines: string[] = [];
  const server = createServer((req, res) => {
    attachAccessLog(req, res, { mode, slowMs, write: (line) => lines.push(line) });
    handler(req, res);
  });
  await listenFetchSafe(server);
  const { port } = server.address() as AddressInfo;
  try {
    await request(`http://127.0.0.1:${port}`);
    // finish 事件在响应写完之后触发，给一拍时间
    await new Promise((resolve) => setTimeout(resolve, 50));
    return lines;
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  }
}

test('errors 模式：2xx 快速请求不记；4xx 与慢请求必记', async () => {
  const okLines = await runServer(
    'errors',
    500,
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    },
    (base) => fetch(`${base}/api/media`).then(() => undefined),
  );
  expect(okLines, '正常请求不刷屏').toEqual([]);

  const errorLines = await runServer(
    'errors',
    500,
    (_req, res) => {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{"error":"missing"}');
    },
    (base) => fetch(`${base}/api/media/ghost`).then(() => undefined),
  );
  expect(errorLines).toHaveLength(1);
  expect(errorLines[0]).toContain('GET /api/media/ghost 404');
  expect(errorLines[0]).toContain('(error)');

  const slowLines = await runServer(
    'errors',
    20,
    (_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      }, 80);
    },
    (base) => fetch(`${base}/api/media`).then(() => undefined),
  );
  expect(slowLines).toHaveLength(1);
  expect(slowLines[0], '慢请求即使 2xx 也记').toContain('(slow)');
  expect(slowLines[0]).toMatch(/200 \d+\.\dms/);
});

test('all 模式记所有请求；off 模式什么都不记', async () => {
  const all = await runServer(
    'all',
    5000,
    (_req, res) => {
      res.writeHead(200);
      res.end('ok');
    },
    (base) => fetch(`${base}/health`).then(() => undefined),
  );
  expect(all).toHaveLength(1);
  expect(all[0]).toContain('GET /health 200');

  const off = await runServer(
    'off',
    1,
    (_req, res) => {
      res.writeHead(500);
      res.end('boom');
    },
    (base) => fetch(`${base}/api/media`).then(() => undefined),
  );
  expect(off).toEqual([]);
});

test('路径归一：UUID 段折叠成 :id，query 不进日志', () => {
  expect(normalizeLogPath('/api/media/2f1c3d4e-5a6b-7c8d-9e0f-1a2b3c4d5e6f')).toBe(
    '/api/media/:id',
  );
  expect(normalizeLogPath('/api/media?limit=200&q=x')).toBe('/api/media');
  expect(normalizeLogPath('/health')).toBe('/health');
  // 非 UUID 的 id（如 mark 短 id）保持原样，便于排查
  expect(normalizeLogPath('/api/marks/abc123')).toBe('/api/marks/abc123');
});

test('配置：默认 errors + 1s；env 覆盖；非法值抛 RangeError', () => {
  expect(loadConfig({}).accessLog).toBe('errors');
  expect(loadConfig({}).slowRequestMs).toBe(DEFAULT_SERVER_CONFIG.slowRequestMs);
  expect(loadConfig({ UMM_SERVER_ACCESS_LOG: 'all' }).accessLog).toBe('all');
  expect(loadConfig({ UMM_SERVER_ACCESS_LOG: 'off' }).accessLog).toBe('off');
  expect(loadConfig({ UMM_SERVER_SLOW_REQUEST_MS: '250' }).slowRequestMs).toBe(250);
  expect(() => loadConfig({ UMM_SERVER_ACCESS_LOG: 'verbose' })).toThrow(RangeError);
  expect(() => loadConfig({ UMM_SERVER_SLOW_REQUEST_MS: '0' })).toThrow(RangeError);
});
