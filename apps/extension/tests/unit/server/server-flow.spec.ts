import { test, expect } from '@playwright/test';
import { EventLog } from '@umm/server/flow/events';
import { FlowRegistry, type FlowContext } from '@umm/server/flow/registry';
import { registerBuiltinFlows } from '@umm/server/flow/flows';
import { createApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * 服务流层（ADR-118 D5）：事件 outbox 的有界性/顺序，注册中心的派发与未知流拒绝，
 * 以及内置流的注册清单。纯单元面——不启 HTTP 端口。
 */

test.describe('@umm/server 服务流（registry + events）', () => {
  test('EventLog：有界（MAX 500）、list 新→旧、limit 边界夹紧', () => {
    const log = new EventLog();
    expect(log.size).toBe(0);
    expect(log.list()).toEqual([]);

    for (let index = 0; index < 505; index += 1) {
      log.emit('test.event', { index });
    }
    expect(log.size, '超出上限后只保留最近 500 条').toBe(500);

    const newest = log.list(3);
    expect(newest.map((event) => (event.payload as { index: number }).index)).toEqual([
      504, 503, 502,
    ]);
    expect(newest[0]!.type).toBe('test.event');
    expect(newest[0]!.id).not.toBe('');
    expect(Date.parse(newest[0]!.at)).not.toBeNaN();

    expect(log.list(0)).toEqual([]);
    expect(log.list(-5)).toEqual([]);
    expect(log.list(10_000)).toHaveLength(500);
    expect(log.list(1.8), '非整数按向下取整').toHaveLength(1);
  });

  test('EventLog 内存形态：prune 按 at 删除（无 DB 的轻量调用方）', () => {
    let current = new Date('2026-01-01T00:00:00.000Z');
    const log = new EventLog(undefined, { now: () => current });
    log.emit('old', {});
    current = new Date('2026-02-01T00:00:00.000Z');
    log.emit('new', {});
    expect(log.size).toBe(2);
    expect(log.prune('2026-01-15T00:00:00.000Z')).toBe(1);
    expect(log.list().map((event) => event.type)).toEqual(['new']);
  });

  test('FlowRegistry：同步/异步 handler 均可注册；未知流明确报错；重名覆盖', async () => {
    const registry = new FlowRegistry();
    const ctx = {} as FlowContext;

    registry.register<{ value: number }, number>('double', (input) => input.value * 2);
    await expect(registry.run('double', { value: 21 }, ctx)).resolves.toBe(42);

    registry.register<{ value: number }, number>('async-add', async (input) => input.value + 1);
    await expect(registry.run('async-add', { value: 41 }, ctx)).resolves.toBe(42);

    registry.register<{ value: number }, number>('double', (input) => input.value * 10);
    await expect(registry.run('double', { value: 4 }, ctx)).resolves.toBe(40);

    expect(registry.has('missing')).toBe(false);
    await expect(registry.run('missing', {}, ctx)).rejects.toThrow('Unknown flow: missing');
  });

  test('内置流注册清单（新增业务 = 注册新 flow，不动路由骨架）', () => {
    const registry = new FlowRegistry();
    registerBuiltinFlows(registry);
    for (const name of [
      'ingest.records.upsert',
      'ingest.records.sync',
      'ingest.media',
      'media.create',
      'media.update',
      'marks.set',
    ]) {
      expect(registry.has(name), `内置流 ${name} 应已注册`).toBe(true);
    }
  });

  test('createApp 装配：flow 注册中心可用 + 事件随写入增长（组合根不漂移）', async () => {
    const app = createApp({ ...DEFAULT_SERVER_CONFIG, port: 0, dbPath: ':memory:' });
    try {
      // 直接走 flow（等价于路由校验后的调用），事件应落进同一 EventLog
      await app.flow.run(
        'ingest.records.upsert',
        {
          store: 'douban_records',
          entries: [
            {
              key: 'movie::1',
              record: {
                url: 'https://example.test/1',
                status: 0,
                rating: 0,
                updatedAt: '2026-12-01T00:00:00.000Z',
                linkedIds: {},
              },
            },
          ],
        },
        {
          db: app.db,
          repo: app.repo,
          media: app.media,
          marks: app.marks,
          events: app.events,
        },
      );
      expect(app.repo.listTables()).toEqual([{ store: 'douban_movie', count: 1 }]);
      expect(app.events.list(1)[0]?.type).toBe('records.upserted');
    } finally {
      app.close();
    }
  });
});
