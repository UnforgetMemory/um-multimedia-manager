import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../helpers/fetch-safe-port';
import { runMirrorSync } from '@/provider/local-server/sync-all';
import { StoreRecord } from '@umm/domain/record/store-record';

interface CapturedRequest {
  url?: string;
  body: unknown;
}

async function startStub(
  respond: (captured: CapturedRequest, res: ServerResponse) => void,
): Promise<{ base: string; captured: CapturedRequest[]; close(): Promise<void> }> {
  const captured: CapturedRequest[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
      const item: CapturedRequest = { url: req.url, body };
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

const ok =
  (accepted: number, removed = 0) =>
  (_c: CapturedRequest, res: ServerResponse) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ accepted, removed }));
  };

const watchedSnapshot = (subject: number) =>
  StoreRecord.fresh(`https://movie.douban.com/subject/${subject}/`)
    .markAsWatched()
    .updateRating(8)
    .toSnapshot();

test.describe('镜像全量推送核心（P5-3 · runMirrorSync）', () => {
  test('按给定 store 列表逐个整包推送（sync），快照映射与汇总正确', async () => {
    const stub = await startStub(ok(2, 1));
    try {
      const douban = [
        { key: 'movie::1', record: watchedSnapshot(1) },
        { key: 'movie::2', record: watchedSnapshot(2) },
      ];
      const imdb = [{ key: 'movie::tt1375666', record: watchedSnapshot(3) }];
      const summary = await runMirrorSync({
        stores: ['douban_records', 'imdb_records'],
        baseUrl: stub.base,
        readAll: async (store) => (store === 'douban_records' ? douban : imdb),
      });

      expect(summary).toMatchObject({
        stores: 2,
        pushed: 2,
        failed: 0,
        accepted: 4,
        removed: 2,
      });
      expect(stub.captured).toHaveLength(2);

      const first = stub.captured[0]?.body as {
        store: string;
        mode: string;
        entries: Array<{ key: string; record: Record<string, unknown> }>;
      };
      expect(first.store).toBe('douban_records');
      expect(first.mode).toBe('sync');
      expect(first.entries.map((e) => e.key)).toEqual(['movie::1', 'movie::2']);
      // 读边界即快照：载荷原样透传 readAll 的产物（不再二次映射）
      expect(first.entries[0]?.record).toEqual(douban[0]?.record);

      const second = stub.captured[1]?.body as { store: string };
      expect(second.store).toBe('imdb_records');

      const outcomes = summary.outcomes;
      expect(outcomes[0]).toMatchObject({ store: 'douban_records', ok: true, entries: 2 });
    } finally {
      await stub.close();
    }
  });

  test('空 store 也推送（空集 = 清空镜像，删除传播）', async () => {
    const stub = await startStub(ok(0, 3));
    try {
      const summary = await runMirrorSync({
        stores: ['douban_records'],
        baseUrl: stub.base,
        readAll: async () => [],
      });
      expect(summary).toMatchObject({ pushed: 1, failed: 0, accepted: 0, removed: 3 });
      const body = stub.captured[0]?.body as { mode: string; entries: unknown[] };
      expect(body.mode).toBe('sync');
      expect(body.entries).toEqual([]);
    } finally {
      await stub.close();
    }
  });

  test('单 store 推失败不中断其余：逐 store 标记错误，后续 store 照常推送', async () => {
    const stub = await startStub((captured, res) => {
      const body = captured.body as { store: string };
      if (body.store === 'douban_records') {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'boom' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 1, removed: 0 }));
    });
    try {
      const summary = await runMirrorSync({
        stores: ['douban_records', 'imdb_records'],
        baseUrl: stub.base,
        readAll: async (store) => [{ key: `${store}::k`, record: watchedSnapshot(1) }],
      });
      expect(summary).toMatchObject({ stores: 2, pushed: 1, failed: 1, accepted: 1 });
      expect(summary.outcomes[0]).toMatchObject({ store: 'douban_records', ok: false });
      expect((summary.outcomes[0] as { error: string }).error).toContain('HTTP 500');
      expect(summary.outcomes[1]).toMatchObject({ store: 'imdb_records', ok: true });
      expect(stub.captured).toHaveLength(2);
    } finally {
      await stub.close();
    }
  });

  test('读侧失败（readAll 抛错）同样逐 store 标记且不中断', async () => {
    const stub = await startStub(ok(1, 0));
    try {
      const summary = await runMirrorSync({
        stores: ['douban_records', 'imdb_records'],
        baseUrl: stub.base,
        readAll: async (store) => {
          if (store === 'douban_records') throw new Error('idb read failed');
          return [{ key: 'k', record: watchedSnapshot(1) }];
        },
      });
      expect(summary).toMatchObject({ pushed: 1, failed: 1 });
      expect(summary.outcomes[0]).toMatchObject({ store: 'douban_records', ok: false });
      expect((summary.outcomes[0] as { error: string }).error).toContain('idb read failed');
    } finally {
      await stub.close();
    }
  });
});
