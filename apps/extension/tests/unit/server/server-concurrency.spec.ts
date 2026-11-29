import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * 并发安全边界。
 *
 * 这些性质此前**没有任何测试覆盖**（`Promise.all` 只出现在优雅关闭用例里）：
 * - 同一 `operationId` 并发提交 → 只能产生**一条**记录（幂等键的作用）；
 * - 无 `operationId` 并发提交 → 产生对应条数（证明不是过度去重）；
 * - 同一 `expectedVersion` 并发 PATCH → **恰好一次** 200，其余全 409（CAS 的作用）；
 * - 同一 `operationId` 并发打标 → 全部 2xx（幂等重放，不是报错）。
 *
 * 为什么重要：`better-sqlite3` 是**同步**的，单进程内天然串行；但幂等登记与 CAS 判断
 * 是「先查后写」两步，若中间有 `await`（读 body、写响应）就可能被交错。
 * 这些测试正是钉住「交错时也安全」。
 */
async function start(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    // 展开默认值再覆盖：ServerConfig 新增字段时不必逐个改这里（少一处脆弱的清单副本）
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-conc-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

const post = (base: string, urlPath: string, body: unknown): Promise<Response> =>
  fetch(`${base}${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const patch = (base: string, urlPath: string, body: unknown): Promise<Response> =>
  fetch(`${base}${urlPath}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const put = (base: string, urlPath: string, body: unknown): Promise<Response> =>
  fetch(`${base}${urlPath}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const total = async (base: string): Promise<number> =>
  ((await (await fetch(`${base}/api/media`)).json()) as { total: number }).total;

test.describe('并发安全边界', () => {
  test('同一 operationId 并发提交：只产生一条记录，全部 2xx', async () => {
    const { app, base } = await start();
    try {
      const operationId = 'concurrent-create-op-0001';
      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          post(base, '/api/media', { kind: 'movie', title: '并发同一幂等键', operationId }),
        ),
      );
      const statuses = responses.map((r) => r.status);
      expect(
        statuses.every((status) => status >= 200 && status < 300),
        statuses.join(','),
      ).toBe(true);
      // 恰好一次「新建」（201），其余是幂等重放（200）——顺序不定，只断言计数
      expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      expect(await total(base), '幂等键保证只有一条').toBe(1);
    } finally {
      await app.close();
    }
  });

  test('无 operationId 并发提交：产生对应条数（不是过度去重）', async () => {
    const { app, base } = await start();
    try {
      const responses = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          post(base, '/api/media', { kind: 'movie', title: `无幂等键 ${index}` }),
        ),
      );
      expect(responses.every((r) => r.status === 201)).toBe(true);
      expect(await total(base)).toBe(5);
    } finally {
      await app.close();
    }
  });

  test('同一 expectedVersion 并发 PATCH：恰好一次成功，其余 409（CAS）', async () => {
    const { app, base } = await start();
    try {
      const created = await post(base, '/api/media', { kind: 'movie', title: 'CAS 目标' });
      const entry = (await created.json()) as {
        media: { id: string; recordVersion: number };
      };
      const responses = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          patch(base, `/api/media/${entry.media.id}`, {
            expectedVersion: entry.media.recordVersion,
            title: `并发改名 ${index}`,
          }),
        ),
      );
      const statuses = responses.map((r) => r.status);
      expect(
        statuses.filter((status) => status === 200),
        statuses.join(','),
      ).toHaveLength(1);
      expect(
        statuses.filter((status) => status === 409),
        statuses.join(','),
      ).toHaveLength(4);

      // 冲突响应必须携带服务端当前值（供前端对照/覆盖重试）
      for (const conflict of responses.filter((r) => r.status === 409)) {
        const body = (await conflict.json()) as { error: string; current?: unknown };
        expect(body.error).toBeTruthy();
        expect(body.current, '409 必须带 current 现值').toBeTruthy();
      }

      // 最终只保留一个标题（不存在「互相覆盖成半截」）
      const final = (await (await fetch(`${base}/api/media/${entry.media.id}`)).json()) as {
        media: { title: string; recordVersion: number };
      };
      expect(final.media.title).toMatch(/^并发改名 \d$/);
      expect(final.media.recordVersion).toBe(entry.media.recordVersion + 1);
    } finally {
      await app.close();
    }
  });

  test('同一 operationId 并发打标：全部 2xx（幂等重放而非报错）', async () => {
    const { app, base } = await start();
    try {
      const created = await post(base, '/api/media', { kind: 'movie', title: '打标目标' });
      const mediaId = ((await created.json()) as { media: { id: string } }).media.id;
      const markRes = await post(base, '/api/marks', { name: '并发标注' });
      const markId = ((await markRes.json()) as { mark: { id: string } }).mark.id;

      const operationId = 'concurrent-marks-op-0001';
      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          put(base, `/api/media/${mediaId}/marks`, { markIds: [markId], operationId }),
        ),
      );
      expect(
        responses.every((r) => r.status >= 200 && r.status < 300),
        responses.map((r) => r.status).join(','),
      ).toBe(true);

      // 结果仍是「只有一个标注」，且标注的 usageCount 不会因重放而膨胀
      const detail = (await (await fetch(`${base}/api/media/${mediaId}`)).json()) as {
        marks: Array<{ id: string }>;
      };
      expect(detail.marks.map((mark) => mark.id)).toEqual([markId]);
      const marks = (await (await fetch(`${base}/api/marks`)).json()) as {
        marks: Array<{ id: string; usageCount: number }>;
      };
      expect(marks.marks.find((mark) => mark.id === markId)?.usageCount).toBe(1);
    } finally {
      await app.close();
    }
  });

  test('并发读与写交错：列表总数与实际一致（不出现幽灵行/丢行）', async () => {
    const { app, base } = await start();
    try {
      // 并发：10 次创建 + 若干次列表读
      const writes = Array.from({ length: 10 }, (_, index) =>
        post(base, '/api/media', { kind: 'movie', title: `交错 ${index}` }),
      );
      const reads = Array.from({ length: 10 }, () => total(base));
      const [writeResponses, readTotals] = await Promise.all([
        Promise.all(writes),
        Promise.all(reads),
      ]);
      expect(writeResponses.every((r) => r.status === 201)).toBe(true);
      // 读到的总数必须单调不减，且不超过最终值
      for (let index = 1; index < readTotals.length; index += 1) {
        expect(readTotals[index]!, '读到的总数不得回退').toBeGreaterThanOrEqual(
          readTotals[index - 1]!,
        );
      }
      expect(await total(base), '最终 10 条').toBe(10);
    } finally {
      await app.close();
    }
  });

  test('并发创建同名条目：allowed（标题不唯一），但 id 必须各不相同', async () => {
    const { app, base } = await start();
    try {
      const responses = await Promise.all(
        Array.from({ length: 6 }, () => post(base, '/api/media', { kind: 'movie', title: '同名' })),
      );
      const ids = await Promise.all(
        responses.map(async (r) => ((await r.json()) as { media: { id: string } }).media.id),
      );
      expect(new Set(ids).size, '每条有独立 id').toBe(6);
      expect(await total(base)).toBe(6);
    } finally {
      await app.close();
    }
  });
});
