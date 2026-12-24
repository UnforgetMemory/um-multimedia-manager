import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createWarehouseApi } from '@umm/web/warehouse/api';

/**
 * apps/web 数据仓库客户端的请求构造与错误面（stub server，绝不触真 server）。
 * 钉位：默认 limit 不落查询串；q 必须编码；三个端点的路径与响应回解。
 */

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

const json =
  (body: unknown, status = 200) =>
  (_c: Captured, res: ServerResponse) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

const EMPTY_OVERVIEW = {
  overview: {
    totalMedia: 0,
    totalRecords: 0,
    totalLinks: 0,
    totalMarks: 0,
    watched: 0,
    averageRating: null,
    byKind: [],
    byStatus: [],
    byPlatform: [],
  },
};

test.describe('apps/web 数据仓库 API 客户端', () => {
  test('overview / events：路径与默认 limit 按契约构造', async () => {
    const stub = await startStub((captured, res) => {
      if (captured.url?.startsWith('/api/warehouse/overview'))
        return json(EMPTY_OVERVIEW)(captured, res);
      return json({ events: [], total: 0 })(captured, res);
    });
    try {
      const api = createWarehouseApi(stub.base);
      const overview = await api.fetchOverview();
      expect(overview.overview.totalMedia).toBe(0);

      await api.fetchEvents();
      await api.fetchEvents(20);

      expect(stub.captured[0]?.url).toBe('/api/warehouse/overview');
      const defaultEvents = new URL(`http://x${stub.captured[1]?.url ?? ''}`);
      expect(defaultEvents.pathname).toBe('/api/warehouse/events');
      expect(defaultEvents.searchParams.get('limit')).toBe('8');
      const customEvents = new URL(`http://x${stub.captured[2]?.url ?? ''}`);
      expect(customEvents.searchParams.get('limit')).toBe('20');
    } finally {
      await stub.close();
    }
  });

  test('exportBackup：GET /api/media/backup（静态路径不被 /:id 吞）', async () => {
    const payload = {
      formatVersion: 1,
      exportedAt: '2026-12-12T00:00:00.000Z',
      marks: [],
      media: [],
    };
    const stub = await startStub(json(payload));
    try {
      const api = createWarehouseApi(stub.base);
      await expect(api.exportBackup()).resolves.toEqual(payload);
      expect(stub.captured[0]?.url).toBe('/api/media/backup');
    } finally {
      await stub.close();
    }
  });

  test('search：q 编码；默认 30 条不落 limit；自定义 limit 落查询串', async () => {
    const stub = await startStub(json({ hits: [] }));
    try {
      const api = createWarehouseApi(stub.base);
      await api.search('诺兰 & 星际');
      await api.search('movie::1292052', { limit: 10, offset: 20, source: 'record' });

      const first = new URL(`http://x${stub.captured[0]?.url ?? ''}`);
      expect(first.pathname).toBe('/api/warehouse/search');
      expect(first.searchParams.get('q')).toBe('诺兰 & 星际');
      expect(first.searchParams.has('limit')).toBe(false);
      expect(first.searchParams.has('offset')).toBe(false);
      expect(first.searchParams.has('source')).toBe(false);

      const second = new URL(`http://x${stub.captured[1]?.url ?? ''}`);
      expect(second.searchParams.get('q')).toBe('movie::1292052');
      expect(second.searchParams.get('limit')).toBe('10');
      expect(second.searchParams.get('offset')).toBe('20');
      expect(second.searchParams.get('source')).toBe('record');
    } finally {
      await stub.close();
    }
  });

  test('错误面：非 2xx 抛错并带服务端 error 消息（非 JSON 体保留状态码）', async () => {
    const stub = await startStub((captured, res) => {
      if (captured.url?.startsWith('/api/warehouse/search')) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid query: q: Required' }));
        return;
      }
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('boom');
    });
    try {
      const api = createWarehouseApi(stub.base);
      await expect(api.search('x')).rejects.toThrow(/HTTP 400: Invalid query/);
      await expect(api.fetchOverview()).rejects.toThrow(/HTTP 500$/);
    } finally {
      await stub.close();
    }
  });
});
