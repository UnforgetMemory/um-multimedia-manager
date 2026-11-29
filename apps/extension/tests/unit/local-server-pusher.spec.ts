import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../helpers/fetch-safe-port';
import { createMirrorPusher } from '@/provider/local-server/pusher';
import type { MediaDatabase } from '@/engine/database/models';
import type { DataScheduler } from '@/engine/data-scheduler/data-scheduler';
import type { ScheduleOptions } from '@/engine/data-scheduler/types';
import type { StoreRecordSnapshot } from '@/types';
import { StoreRecord } from '@umm/domain/record/store-record';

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
      // 关连接（keep-alive 闲置 socket 与 server.close 的时序在 Windows 会触发
      // libuv 句柄断言打印）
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

const watchedSnapshot = (subject: number) =>
  StoreRecord.fresh(`https://movie.douban.com/subject/${subject}/`)
    .markAsWatched()
    .updateRating(8)
    .toSnapshot();

test.describe('镜像推送器（P5-3 · createMirrorPusher）', () => {
  test('pushNow：经 scheduler 读（DB_GET_ALL 同款缓存口径）→ 逐 store 整包推送', async () => {
    const stub = await startStub((_c, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 1, removed: 1 }));
    });
    try {
      const doubanRecord = watchedSnapshot(1);
      const table: Record<string, Array<{ key: string; record: StoreRecordSnapshot }>> = {
        douban_records: [{ key: 'movie::1', record: doubanRecord }],
        imdb_records: [],
      };
      const readCalls: Array<{ store: string; options: ScheduleOptions | undefined }> = [];
      const db = {
        getAll: async (store: string) => table[store] ?? [],
      } satisfies Pick<MediaDatabase, 'getAll'>;
      const scheduler = {
        schedule: async <T>(operation: () => Promise<T>, options?: ScheduleOptions) => {
          readCalls.push({ store: options?.storeName ?? '?', options });
          return operation();
        },
      } satisfies Pick<DataScheduler, 'schedule'>;

      const pusher = createMirrorPusher({
        db,
        scheduler,
        stores: ['douban_records', 'imdb_records'],
        getBaseUrl: () => Promise.resolve(stub.base),
      });
      const summary = await pusher.pushNow();

      expect(summary).toMatchObject({ stores: 2, pushed: 2, failed: 0, accepted: 2, removed: 2 });

      // 读路径契约：与 DB_GET_ALL 相同（优先级/缓存键/TTL）——防镜像读穿缓存口径漂移
      expect(readCalls).toHaveLength(2);
      expect(readCalls[0]?.store).toBe('douban_records');
      expect(readCalls[0]?.options).toEqual({
        priority: 'MEDIUM',
        storeName: 'douban_records',
        cacheKey: 'all:douban_records',
        cacheTTL: 5000,
      });

      // 推路径：store 顺序稳定，载荷为 sync 整包（快照）
      const first = stub.captured[0]?.body as {
        store: string;
        mode: string;
        entries: Array<{ key: string; record: Record<string, unknown> }>;
      };
      expect(first.store).toBe('douban_records');
      expect(first.mode).toBe('sync');
      expect(first.entries[0]?.record).toEqual(doubanRecord);
      const second = stub.captured[1]?.body as { store: string; entries: unknown[] };
      expect(second.store).toBe('imdb_records');
      expect(second.entries).toEqual([]);
    } finally {
      await stub.close();
    }
  });

  test('baseUrl 来源失败（设置读取抛错）→ pushNow 整体拒绝', async () => {
    const pusher = createMirrorPusher({
      db: { getAll: async () => [] },
      scheduler: { schedule: async (op) => op() },
      stores: ['douban_records'],
      getBaseUrl: () => {
        throw new Error('settings read failed');
      },
    });
    await expect(pusher.pushNow()).rejects.toThrow(/settings read failed/);
  });
});
