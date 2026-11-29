import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApi } from '@umm/web/api';

/** apps/web 只读 API 客户端的查询串构造与错误面（stub server，绝不触真 server）。 */

interface Captured {
  url?: string;
}

async function startStub(
  respond: (captured: Captured, res: ServerResponse) => void,
): Promise<{ base: string; captured: Captured[]; close(): Promise<void> }> {
  const captured: Captured[] = [];
  const server = createServer((req, res) => {
    const item: Captured = { url: req.url };
    captured.push(item);
    res.setHeader('connection', 'close');
    respond(item, res);
  });
  const port = await listenFetchSafe(server);
  return {
    base: `http://127.0.0.1:${port}`,
    captured,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

const json = (body: unknown) => (_c: Captured, res: ServerResponse) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

test.describe('apps/web api 客户端', () => {
  test('health / stores：直取并回解（路径与解析正确）', async () => {
    const stub = await startStub((captured, res) => {
      if (captured.url === '/health') return json({ ok: true, schemaVersion: 1 })(captured, res);
      return json({ stores: [{ store: 'douban_records', count: 2 }] })(captured, res);
    });
    try {
      const api = createApi(stub.base);
      expect(await api.fetchHealth()).toEqual({ ok: true, schemaVersion: 1 });
      expect(await api.fetchStores()).toEqual({ stores: [{ store: 'douban_records', count: 2 }] });
      expect(stub.captured.map((c) => c.url)).toEqual(['/health', '/api/stores']);
    } finally {
      await stub.close();
    }
  });

  test('records：查询串按契约构造（status 缺省不出现；limit/offset 必带）', async () => {
    const stub = await startStub(json({ entries: [] }));
    try {
      const api = createApi(stub.base);
      await api.fetchRecords({ store: 'douban_records', limit: 50, offset: 100 });
      await api.fetchRecords({ store: 'douban_records', status: 2, limit: 50, offset: 0 });

      const first = new URL(`http://x${stub.captured[0]?.url ?? ''}`);
      expect(first.pathname).toBe('/api/records');
      expect(first.searchParams.get('store')).toBe('douban_records');
      expect(first.searchParams.get('limit')).toBe('50');
      expect(first.searchParams.get('offset')).toBe('100');
      expect(first.searchParams.has('status')).toBe(false);

      const second = new URL(`http://x${stub.captured[1]?.url ?? ''}`);
      expect(second.searchParams.get('status')).toBe('2');
      expect(second.searchParams.get('offset')).toBe('0');

      // q：非空透传；空串视为缺席（不得产生空 q 参数）
      await api.fetchRecords({ store: 'douban_records', q: '诺兰', limit: 50, offset: 0 });
      const third = new URL(`http://x${stub.captured[2]?.url ?? ''}`);
      expect(third.searchParams.get('q')).toBe('诺兰');
      await api.fetchRecords({ store: 'douban_records', q: '', limit: 50, offset: 0 });
      const fourth = new URL(`http://x${stub.captured[3]?.url ?? ''}`);
      expect(fourth.searchParams.has('q')).toBe(false);
    } finally {
      await stub.close();
    }
  });

  test('错误面：非 2xx 抛错并带服务端 error 消息（非 JSON 体保留状态码）', async () => {
    const stub = await startStub((captured, res) => {
      if (captured.url === '/health') {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'db locked' }));
        return;
      }
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('boom');
    });
    try {
      const api = createApi(stub.base);
      await expect(api.fetchHealth()).rejects.toThrow(/HTTP 503: db locked/);
      await expect(api.fetchStores()).rejects.toThrow(/HTTP 500$/);
    } finally {
      await stub.close();
    }
  });
});
