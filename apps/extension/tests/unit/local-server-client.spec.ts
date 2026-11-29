import { test, expect } from '@playwright/test';
import { createServer, type ServerResponse } from 'node:http';
import { listenFetchSafe } from '../helpers/fetch-safe-port';
import { pushStoreSync } from '@/provider/local-server/client';

interface CapturedRequest {
  method?: string;
  url?: string;
  contentType?: string;
  body: unknown;
}

async function startStub(
  respond: (captured: CapturedRequest, res: ServerResponse) => void,
): Promise<{
  base: string;
  captured: CapturedRequest[];
  close(): Promise<void>;
}> {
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
      const item: CapturedRequest = {
        method: req.method,
        url: req.url,
        contentType: req.headers['content-type'],
        body,
      };
      captured.push(item);
      respond(item, res);
    });
  });
  const port = await listenFetchSafe(server);
  return {
    base: `http://127.0.0.1:${port}`,
    captured,
    close: () =>
      new Promise<void>((resolve, reject) => {
        // keep-alive 的闲置 socket 与 close() 在 Windows 上会触发 libuv 句柄断言
        // （async.c:94）；先断所有连接再关闭，保证 teardown 确定性。
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

const entry = (key: string) => ({
  key,
  record: {
    url: 'https://movie.douban.com/subject/1/',
    status: 0,
    rating: 0,
    updatedAt: '2026-10-09T00:00:00.000Z',
    linkedIds: {},
  },
});

test.describe('local-server 推送传输层（P5-3 · 形态 A 镜像）', () => {
  test('整包单请求：POST /api/ingest/records，sync 模式，store/entries 原样且尾斜杠归一', async () => {
    const stub = await startStub((_captured, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 2, removed: 1 }));
    });
    try {
      const entries = [entry('movie::1'), entry('movie::2')];
      const result = await pushStoreSync({
        baseUrl: `${stub.base}/`,
        store: 'douban_records',
        entries,
      });
      expect(result).toEqual({ accepted: 2, removed: 1 });
      expect(stub.captured).toHaveLength(1);
      const request = stub.captured[0];
      expect(request?.method).toBe('POST');
      expect(request?.url).toBe('/api/ingest/records');
      expect(request?.contentType).toBe('application/json');
      expect(request?.body).toEqual({ store: 'douban_records', mode: 'sync', entries });
    } finally {
      await stub.close();
    }
  });

  test('不可分批：1500 条仍是一次请求（sync 分批发会在批间互相删除）', async () => {
    const stub = await startStub((_captured, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ accepted: 1500, removed: 0 }));
    });
    try {
      const entries = Array.from({ length: 1500 }, (_, i) => entry(`movie::${i}`));
      const result = await pushStoreSync({ baseUrl: stub.base, store: 's', entries });
      expect(result.accepted).toBe(1500);
      expect(stub.captured).toHaveLength(1);
      const firstBody = stub.captured[0]?.body as { entries?: unknown[] } | undefined;
      expect(firstBody?.entries).toHaveLength(1500);
    } finally {
      await stub.close();
    }
  });

  test('HTTP 错误：状态码与服务端 error 消息进异常', async () => {
    const stub = await startStub((_captured, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid ingest payload: boom' }));
    });
    try {
      await expect(pushStoreSync({ baseUrl: stub.base, store: 's', entries: [] })).rejects.toThrow(
        /HTTP 400: Invalid ingest payload: boom/,
      );
    } finally {
      await stub.close();
    }
  });

  test('协议漂移·缺字段：200 但响应体不含 accepted/removed → 明确抛错', async () => {
    const hollow = await startStub((_captured, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    try {
      await expect(
        pushStoreSync({ baseUrl: hollow.base, store: 's', entries: [] }),
      ).rejects.toThrow(/unexpected response body/);
    } finally {
      await hollow.close();
    }
  });

  test('协议漂移·非 JSON：200 但响应体不是 JSON → 明确抛错', async () => {
    const nonJson = await startStub((_captured, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('pong');
    });
    try {
      await expect(
        pushStoreSync({ baseUrl: nonJson.base, store: 's', entries: [] }),
      ).rejects.toThrow(/non-JSON response body/);
    } finally {
      await nonJson.close();
    }
  });

  test('传输失败：fetch 拒绝原样上抛（不吞错）', async () => {
    await expect(
      pushStoreSync({
        baseUrl: 'http://127.0.0.1:1',
        store: 's',
        entries: [],
        fetchImpl: () => Promise.reject(new Error('dial fail')),
      }),
    ).rejects.toThrow(/dial fail/);
  });

  test('超时：signal 到期（abort）→ 中止抛错且原因带 timeout 字样', async () => {
    // 用「只认 abort 信号的 fetch 桩」替代真挂起 socket（Windows 上 abort 与
    // server.close 的时序竞态会触发 libuv 断言）。桩在无 signal 时永不 settle
    // ⇒ 客户端若不再设置超时信号，本用例将超时失败（负控成立）。
    const failure = await pushStoreSync({
      baseUrl: 'http://127.0.0.1:9',
      store: 's',
      entries: [],
      timeoutMs: 100,
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) return;
          if (signal.aborted) {
            reject(signal.reason);
            return;
          }
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).not.toBeNull();
    const chain = `${String(failure)} | ${String((failure as { cause?: unknown }).cause)}`;
    expect(chain).toMatch(/timeout/i);
  });
});
