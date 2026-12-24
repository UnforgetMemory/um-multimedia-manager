import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { ApiHttpError, MediaConflictError, createMoviesApi } from '@umm/web/movies/api';

/**
 * apps/web 电影模块 API 客户端的请求构造与错误面（stub server，绝不触真 server）。
 * 关键钉位：setMediaMarks 必须走 **PUT**（曾误用 POST → 路由 404；web e2e 抓回）。
 */

interface Captured {
  method?: string;
  url?: string;
  body?: string;
}

async function startStub(
  respond: (captured: Captured, res: ServerResponse) => void,
): Promise<{ base: string; captured: Captured[]; close(): Promise<void> }> {
  const captured: Captured[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      const item: Captured = {
        method: req.method,
        url: req.url,
        body: body === '' ? undefined : body,
      };
      captured.push(item);
      res.setHeader('connection', 'close');
      respond(item, res);
    });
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

test.describe('apps/web 电影模块 API 客户端', () => {
  test('fetchMedia：查询串按契约构造（缺省 kind/status/q 不出现；sort/limit/offset 必带）', async () => {
    const stub = await startStub(json({ entries: [], total: 0 }));
    try {
      const api = createMoviesApi(stub.base);
      await api.fetchMedia({});
      const bare = new URL(`http://x${stub.captured[0]?.url ?? ''}`);
      expect(bare.pathname).toBe('/api/media');
      expect(bare.searchParams.get('limit')).toBe('100');
      expect(bare.searchParams.get('offset')).toBe('0');
      expect(bare.searchParams.has('kind')).toBe(false);
      expect(bare.searchParams.has('status')).toBe(false);
      expect(bare.searchParams.has('q')).toBe(false);

      await api.fetchMedia({
        kind: 'movie',
        status: 2,
        q: '诺兰',
        sort: 'rating',
        limit: 20,
        offset: 40,
      });
      const full = new URL(`http://x${stub.captured[1]?.url ?? ''}`);
      expect(full.searchParams.get('kind')).toBe('movie');
      expect(full.searchParams.get('status')).toBe('2');
      expect(full.searchParams.get('q')).toBe('诺兰');
      expect(full.searchParams.get('sort')).toBe('rating');
      expect(full.searchParams.get('limit')).toBe('20');
      expect(full.searchParams.get('offset')).toBe('40');
    } finally {
      await stub.close();
    }
  });

  test('fetchMediaDetail：路径编码（id 含特殊字符不破路径）', async () => {
    const stub = await startStub(json({ media: { id: 'x' }, links: [], marks: [] }));
    try {
      const api = createMoviesApi(stub.base);
      await api.fetchMediaDetail('id with space');
      expect(stub.captured[0]?.url).toBe('/api/media/id%20with%20space');
      expect(stub.captured[0]?.method).toBe('GET');
    } finally {
      await stub.close();
    }
  });

  test('写面方法契约：create=POST / update=PATCH / setMediaMarks=PUT / deleteMark=DELETE', async () => {
    const stub = await startStub((captured, res) => {
      if (captured.url === '/api/marks/m1' && captured.method === 'DELETE') {
        return json({ deleted: true })(captured, res);
      }
      if (captured.method === 'DELETE' && captured.url?.startsWith('/api/media/m1?')) {
        res.writeHead(204, { 'content-type': 'application/json' });
        res.end();
        return;
      }
      return json({ media: { id: 'm' }, mark: { id: 'm1' }, marks: [] })(captured, res);
    });
    try {
      const api = createMoviesApi(stub.base);
      await api.createMedia({ kind: 'movie', title: '甲' });
      await api.updateMedia('m1', { expectedVersion: 1, title: '乙' });
      await api.setMediaMarks('m1', ['k1', 'k2']);
      await api.deleteMedia('m1', 2);
      await api.createMark({ name: '标注' });
      await api.updateMark('m1', { color: null });
      await api.deleteMark('m1');

      expect(stub.captured.map((c) => `${c.method} ${c.url}`)).toEqual([
        'POST /api/media',
        'PATCH /api/media/m1',
        'PUT /api/media/m1/marks',
        'DELETE /api/media/m1?expectedVersion=2',
        'POST /api/marks',
        'PATCH /api/marks/m1',
        'DELETE /api/marks/m1',
      ]);
      expect(JSON.parse(stub.captured[2]?.body ?? '')).toEqual({ markIds: ['k1', 'k2'] });
      expect(JSON.parse(stub.captured[5]?.body ?? '')).toEqual({ color: null });
    } finally {
      await stub.close();
    }
  });

  test('409：抛 MediaConflictError 并携带服务端现值', async () => {
    const stub = await startStub((captured, res) => {
      if (captured.method === 'PATCH') {
        return json(
          {
            error: 'media CAS conflict',
            current: { media: { id: 'm1', recordVersion: 2 }, links: [], marks: [] },
          },
          409,
        )(captured, res);
      }
      return json({}, 400)(captured, res);
    });
    try {
      const api = createMoviesApi(stub.base);
      let caught: unknown;
      try {
        await api.updateMedia('m1', { expectedVersion: 1 });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(MediaConflictError);
      expect((caught as MediaConflictError).current.media.recordVersion).toBe(2);

      // 非 409 错误：带状态码与 detail。
      let httpError: unknown;
      try {
        await api.fetchMarks();
      } catch (err) {
        httpError = err;
      }
      expect(httpError).toBeInstanceOf(ApiHttpError);
      expect((httpError as ApiHttpError).status).toBe(400);
      expect((httpError as ApiHttpError).message).toMatch(/HTTP 400/);
    } finally {
      await stub.close();
    }
  });
});
