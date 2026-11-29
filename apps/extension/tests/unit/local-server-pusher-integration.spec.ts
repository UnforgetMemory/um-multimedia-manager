import { test, expect } from '@playwright/test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../helpers/fetch-safe-port';
import { MediaDatabase } from '@/engine/database/models';
import { DB_NAME } from '@/engine/database/schema';
import { DataScheduler } from '@/engine/data-scheduler/data-scheduler';
import { createMirrorPusher } from '@/provider/local-server/pusher';
import { StoreRecord } from '@umm/domain/record/store-record';

/**
 * 读边界端到端钉子：真读栈（fake-indexeddb → DatabaseConnection → MediaDatabase →
 * DataScheduler）+ 假 HTTP。锁的是 P5-3 编排将依赖的核心事实——**推送到线上的载荷
 * 就是库读回的归一化快照**（无领域实例、无二次映射）；写侧印记（recordVersion/id）
 * 经真栈到达载荷。
 */

interface CapturedRequest {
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
      const item: CapturedRequest = { body };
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

// Playwright reuses one worker across spec files; capture the true originals
// at import time so installs here can leave globalThis exactly as found.
const ORIGINAL_INDEXEDDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const ORIGINAL_IDB_KEY_RANGE = Object.getOwnPropertyDescriptor(globalThis, 'IDBKeyRange');

async function withFakeEnv(body: (env: { db: MediaDatabase }) => Promise<void>): Promise<void> {
  const factory = new IDBFactory();
  const g = globalThis as unknown as { indexedDB?: IDBFactory; IDBKeyRange?: typeof IDBKeyRange };
  g.indexedDB = factory;
  g.IDBKeyRange = IDBKeyRange;
  const db = new MediaDatabase();
  try {
    await db.init();
    await body({ db });
  } finally {
    await new Promise<void>((resolve) => {
      const req = factory.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    if (ORIGINAL_INDEXEDDB) Object.defineProperty(globalThis, 'indexedDB', ORIGINAL_INDEXEDDB);
    else delete g.indexedDB;
    if (ORIGINAL_IDB_KEY_RANGE)
      Object.defineProperty(globalThis, 'IDBKeyRange', ORIGINAL_IDB_KEY_RANGE);
    else delete g.IDBKeyRange;
  }
}

test.describe('镜像推送器 · 真读栈集成（P5-3）', () => {
  test('线上载荷 == 库读回的归一化快照；写侧印记（版本/id）经真栈到达；空 store 推空集', async () => {
    const stub = await startStub((_captured, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 2, removed: 1 }));
    });
    try {
      await withFakeEnv(async ({ db }) => {
        const watched = StoreRecord.fresh('https://movie.douban.com/subject/1292052/')
          .markAsWatched()
          .updateRating(9);
        const fresh = StoreRecord.fresh('https://movie.douban.com/subject/1291546/');
        await db.put('douban_records', 'movie::1292052', watched.toSnapshot());
        await db.put('douban_records', 'movie::1291546', fresh.toSnapshot());

        const pusher = createMirrorPusher({
          db,
          scheduler: new DataScheduler(undefined, 10),
          stores: ['douban_records', 'imdb_records'],
          getBaseUrl: () => stub.base,
        });
        const summary = await pusher.pushNow();
        // 假 server 对每个请求都回 {accepted:2, removed:1}；两个 store = 两次请求
        expect(summary).toMatchObject({
          stores: 2,
          pushed: 2,
          failed: 0,
          accepted: 4,
          removed: 2,
        });

        const doubanBody = stub.captured[0]?.body as {
          store: string;
          mode: string;
          entries: Array<{ key: string; record: Record<string, unknown> }>;
        };
        expect(doubanBody.store).toBe('douban_records');
        expect(doubanBody.mode).toBe('sync');
        expect(doubanBody.entries.map((e) => e.key).sort()).toEqual([
          'movie::1291546',
          'movie::1292052',
        ]);

        // 读边界钉死：载荷 == 库读回的同形快照（同一条 normalizeStoreRecord 产出路径）
        const readBack = await db.get('douban_records', 'movie::1292052');
        const pushed = doubanBody.entries.find((e) => e.key === 'movie::1292052')?.record;
        expect(pushed).toEqual(readBack);

        // 写侧印记经真栈到达载荷
        expect(pushed?.status).toBe(2);
        expect(pushed?.rating).toBe(9);
        expect(pushed?.recordVersion).toBe(1);
        expect(typeof pushed?.id).toBe('string');

        const imdbBody = stub.captured[1]?.body as { store: string; entries: unknown[] };
        expect(imdbBody.store).toBe('imdb_records');
        expect(imdbBody.entries).toEqual([]);
      });
    } finally {
      await stub.close();
    }
  });
});
