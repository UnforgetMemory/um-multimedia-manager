import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../helpers/fetch-safe-port';
import { handleLocalServerSync } from '@/entrypoints/background/handlers/local-server';
import { __bindSettingsAreaForTests, type MinimalStorageArea } from '@/engine/settings/items';
import type { MediaDatabase } from '@/engine/database/models';
import { RECORD_STORES } from '@/engine/database/models';
import type { DataScheduler } from '@/engine/data-scheduler/data-scheduler';
import type { LocalServerSyncResult } from '@/types';

/**
 * LOCAL_SERVER_SYNC handler（P5-3 手动镜像同步）。
 *
 * 纪律：**绝不让用例打到真实 8787**（那可能清空用户真实镜像）——URL 一律指向
 * 本文件的一次性 stub；「空串回落默认值」只锁在设置层（settings-items.spec），
 * 不在 handler 层触发真实连接。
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

interface AreaMock extends MinimalStorageArea {
  map: Map<string, unknown>;
}

function createArea(map = new Map<string, unknown>()): AreaMock {
  return {
    map,
    async get(keys) {
      if (keys === null) return Object.fromEntries(map);
      const ks = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of ks) if (map.has(k)) out[k] = map.get(k);
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) map.set(k, v);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) map.delete(k);
    },
  };
}

const fakeDb: Pick<MediaDatabase, 'getAll'> = { getAll: async () => [] };
const fakeScheduler: Pick<DataScheduler, 'schedule'> = {
  schedule: async <T>(operation: () => Promise<T>) => operation(),
};

test.describe('LOCAL_SERVER_SYNC handler（P5-3）', () => {
  test('按设置 URL 对 RECORD_STORES 逐个整包 sync；响应为逐 store 汇总', async () => {
    const stub = await startStub((_c, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 0, removed: 0 }));
    });
    const area = createArea();
    area.map.set('localServerUrl', stub.base);
    __bindSettingsAreaForTests(area);
    try {
      const sent: unknown[] = [];
      await handleLocalServerSync({ db: fakeDb, scheduler: fakeScheduler }, (r) => sent.push(r));

      expect(sent).toHaveLength(1);
      const resp = sent[0] as { success: boolean; data: LocalServerSyncResult };
      expect(resp.success).toBe(true);
      expect(resp.data.stores).toBe(RECORD_STORES.length);
      expect(resp.data.pushed).toBe(RECORD_STORES.length);
      expect(resp.data.failed).toBe(0);

      expect(stub.captured).toHaveLength(RECORD_STORES.length);
      expect(stub.captured.map((c) => (c.body as { store: string; mode: string }).store)).toEqual([
        ...RECORD_STORES,
      ]);
      expect(
        stub.captured.every((c) => {
          const body = c.body as { mode: string; entries: unknown[] };
          return body.mode === 'sync' && body.entries.length === 0;
        }),
      ).toBe(true);
    } finally {
      __bindSettingsAreaForTests(undefined);
      await stub.close();
    }
  });

  test('单 store 失败不中断：success 仍 true，failed/outcomes 如实标记', async () => {
    const first = RECORD_STORES[0] as string;
    const stub = await startStub((captured, res) => {
      const { store } = captured.body as { store: string };
      if (store === first) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'boom' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 0, removed: 0 }));
    });
    const area = createArea();
    area.map.set('localServerUrl', stub.base);
    __bindSettingsAreaForTests(area);
    try {
      const sent: unknown[] = [];
      await handleLocalServerSync({ db: fakeDb, scheduler: fakeScheduler }, (r) => sent.push(r));

      const resp = sent[0] as { success: boolean; data: LocalServerSyncResult };
      expect(resp.success).toBe(true);
      expect(resp.data.failed).toBe(1);
      expect(resp.data.pushed).toBe(RECORD_STORES.length - 1);
      expect(resp.data.outcomes[0]).toMatchObject({ store: first, ok: false });
    } finally {
      __bindSettingsAreaForTests(undefined);
      await stub.close();
    }
  });

  test('设置读取失败 → success:false + 错误消息（不发起任何推送）', async () => {
    const stub = await startStub((_c, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 0, removed: 0 }));
    });
    const area = createArea();
    const broken: AreaMock = {
      ...area,
      get: async () => {
        throw new Error('storage boom');
      },
    };
    __bindSettingsAreaForTests(broken);
    try {
      const sent: unknown[] = [];
      await handleLocalServerSync({ db: fakeDb, scheduler: fakeScheduler }, (r) => sent.push(r));

      const resp = sent[0] as { success: boolean; error: string };
      expect(resp.success).toBe(false);
      expect(resp.error).toContain('storage boom');
      expect(stub.captured).toHaveLength(0);
    } finally {
      __bindSettingsAreaForTests(undefined);
      await stub.close();
    }
  });
});
