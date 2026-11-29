import { test, expect } from '@playwright/test';
import { defineGlobal, initFileSandbox } from './helpers/global-sandbox';

initFileSandbox();
import { CacheManager } from '@/engine/cache/cache-manager';
import { DataScheduler } from '@/engine/data-scheduler/data-scheduler';
import {
  handleDbPut,
  handleDbSyncPageRecord,
  type DbHandlerContext,
} from '@/entrypoints/background/handlers/db';
import type { MediaDatabase } from '@/engine/database/models';
import { RecordService } from '@umm/domain/record/record-service';
import type { IRecordRepository } from '@umm/domain/record/i-record-repository';
import type { StoreRecord } from '@/types';
import type { StoreRecord as DomainStoreRecord } from '@umm/domain/record/store-record';
import { manualSource } from '@umm/domain/record/metadata-sources';

/**
 * Provenance P1（简报 provenance-wave-brief.md §4）：写边界的「manual 永不覆盖」。
 * 驱动真实 handlers + 真实 CacheManager/DataScheduler + 记录式 DB 桩：
 * - origin 存在（采集写）⇒ 读旧值 → applyProvenance → 落库合并结果；
 * - origin 缺省 / 非记录库 ⇒ 逐字节直通（零旁路：不读、不改、同引用落库）。
 */

// ==================== Fixture ====================

interface DbStub {
  db: MediaDatabase;
  puts: Array<{ store: string; key: string; record: StoreRecord }>;
  gets: () => number;
}

function createDbStub(oldMap: Map<string, StoreRecord> = new Map()): DbStub {
  const puts: DbStub['puts'] = [];
  let gets = 0;
  const db = {
    get: async (store: string, key: string) => {
      gets++;
      return oldMap.get(`${store}|${key}`) ?? null;
    },
    put: async (store: string, key: string, record: StoreRecord) => {
      puts.push({ store, key, record });
    },
    batchGet: async () => new Map(),
  } as unknown as MediaDatabase;
  return { db, puts, gets: () => gets };
}

function createContext(dbStub: DbStub): DbHandlerContext {
  const cacheManager = new CacheManager();
  const scheduler = new DataScheduler(cacheManager);
  return { db: dbStub.db, scheduler, recordService: null };
}

const URL_1 = 'https://movie.douban.com/subject/1/';

function rec(over: Partial<StoreRecord> = {}): StoreRecord {
  return {
    url: URL_1,
    status: 2,
    rating: 8,
    linkedIds: {},
    ...over,
  } as StoreRecord;
}

test.describe('DB_PUT × provenance（P1）', () => {
  test.beforeEach(() => {
    defineGlobal('chrome', { runtime: { sendMessage: () => undefined } });
  });
  test.afterEach(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
  });

  test('采集写（origin=douban）：manual 字段保留旧值旧登记，其余字段照写并盖新来源', async () => {
    const old = rec({
      rating: 9,
      comment: '手写备注',
      sources: { rating: manualSource('2026-10-01T00:00:00.000Z') },
    });
    const stub = createDbStub(new Map([['douban_records|movie::1', old]]));
    const ctx = createContext(stub);

    await handleDbPut(
      {
        storeName: 'douban_records',
        key: 'movie::1',
        origin: 'douban',
        record: rec({ status: 1, rating: 3, comment: '手写备注' }),
      },
      ctx,
    );

    expect(stub.gets()).toBe(1);
    const stored = stub.puts[0]!.record;
    expect(stored.rating, 'manual rating 被采集写覆盖').toBe(9);
    expect(stored.sources?.rating).toEqual(manualSource('2026-10-01T00:00:00.000Z'));
    expect(stored.status).toBe(1);
    expect(stored.sources?.status?.source).toBe('douban');
    // comment 无 manual 登记 ⇒ 本次写入重新盖章
    expect(stored.sources?.comment?.source).toBe('douban');
  });

  test('manual 字段在本次写入整字段缺失时放回旧值（替换语义不得清掉手工值）', async () => {
    const old = rec({
      comment: '手写备注',
      sources: { comment: manualSource('2026-10-01T00:00:00.000Z') },
    });
    const stub = createDbStub(new Map([['douban_records|movie::1', old]]));
    const ctx = createContext(stub);

    const incoming = rec();
    delete (incoming as { comment?: string }).comment;
    await handleDbPut(
      { storeName: 'douban_records', key: 'movie::1', origin: 'douban', record: incoming },
      ctx,
    );

    const stored = stub.puts[0]!.record;
    expect(stored.comment).toBe('手写备注');
    expect(stored.sources?.comment?.manual).toBe(true);
  });

  test('origin 缺省 ⇒ 零旁路直通：不读旧值、原引用落库（今日语义逐字节不变）', async () => {
    const stub = createDbStub(new Map([['douban_records|movie::1', rec({ rating: 9 })]]));
    const ctx = createContext(stub);

    const payloadRecord = rec({ status: 1, rating: 3 });
    await handleDbPut({ storeName: 'douban_records', key: 'movie::1', record: payloadRecord }, ctx);

    expect(stub.gets(), '无 origin 不得读旧值').toBe(0);
    expect(stub.puts[0]!.record).toBe(payloadRecord);
  });

  test('origin 存在但非记录库（jav_ids）⇒ 同样直通', async () => {
    const stub = createDbStub();
    const ctx = createContext(stub);

    const payloadRecord = rec();
    await handleDbPut(
      { storeName: 'jav_ids', key: 'ABC-123', origin: 'sehuatang', record: payloadRecord },
      ctx,
    );

    expect(stub.gets()).toBe(0);
    expect(stub.puts[0]!.record).toBe(payloadRecord);
  });
});

test.describe('DB_SYNC_PAGE_RECORD × provenance（P1）', () => {
  test.beforeEach(() => {
    defineGlobal('chrome', { runtime: { sendMessage: () => undefined } });
  });
  test.afterEach(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
  });

  test('origin=platform：进记录服务前应用 manual 保护（旧值经读边界进入合并结果）', async () => {
    const old = rec({ rating: 9, sources: { rating: manualSource('2026-10-01T00:00:00.000Z') } });
    const stub = createDbStub(new Map([['douban_records|movie::1', old]]));

    const saved: Array<{ store: string; snapshot: ReturnType<DomainStoreRecord['toSnapshot']> }> =
      [];
    const repo: IRecordRepository = {
      findByKey: async () => null,
      save: async (storeName: string, record: DomainStoreRecord) => {
        saved.push({ store: storeName, snapshot: record.toSnapshot() });
      },
    };
    const ctx = createContext(stub);
    ctx.recordService = new RecordService(repo);

    const result = await handleDbSyncPageRecord(
      {
        platform: 'douban',
        key: 'movie::1',
        record: rec({ status: 1, rating: 3 }),
      },
      ctx,
    );

    expect(result.success).toBe(true);
    expect(stub.gets()).toBe(1);
    const main = saved.find((s) => s.store === 'douban');
    expect(main, '主记录未保存').toBeDefined();
    expect(main!.snapshot.rating, 'manual rating 被页面采集写覆盖').toBe(9);
    expect(main!.snapshot.sources?.rating?.manual).toBe(true);
    expect(main!.snapshot.status).toBe(1);
    expect(main!.snapshot.sources?.status?.source).toBe('douban');
  });
});
