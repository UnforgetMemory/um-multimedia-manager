import { test, expect } from '@playwright/test';
import { defineGlobal, initFileSandbox } from './helpers/global-sandbox';

initFileSandbox();
import { IDBFactory } from 'fake-indexeddb';
import { MediaDatabase, STORE_NAMES } from '@/engine/database/models';
import { normalizeStoreRecord } from '@/engine/migration/models';
import type { StoreRecord } from '@/types';
import { MediaId } from '@umm/domain/identity/media-id';

const makeRecord = (over: Partial<StoreRecord> = {}): StoreRecord => ({
  url: 'https://example.com/x',
  status: 0,
  rating: 0,
  updatedAt: '2026-10-09T00:00:00.000Z',
  linkedIds: {},
  ...over,
});

test.describe('记录身份（P4-2a）：写戳与读边界', () => {
  test('put 为缺失 id 的记录补戳；get 返回同一 id', async () => {
    defineGlobal('indexedDB', new IDBFactory());
    const db = new MediaDatabase();
    await db.init();
    await db.put(STORE_NAMES.DOUBAN, 'movie::1', makeRecord());
    const got = await db.get(STORE_NAMES.DOUBAN, 'movie::1');
    expect(typeof got?.id).toBe('string');
    expect(MediaId.fromString(got?.id ?? '')).not.toBeNull();
  });

  test('重写绝不改写既有 id；recordVersion 照常递增', async () => {
    defineGlobal('indexedDB', new IDBFactory());
    const db = new MediaDatabase();
    await db.init();
    await db.put(STORE_NAMES.DOUBAN, 'movie::1', makeRecord());
    const first = await db.get(STORE_NAMES.DOUBAN, 'movie::1');
    expect(first).not.toBeNull();
    const id = first?.id;
    await db.put(STORE_NAMES.DOUBAN, 'movie::1', makeRecord({ status: 2, id }));
    const second = await db.get(STORE_NAMES.DOUBAN, 'movie::1');
    expect(second?.id).toBe(id);
    expect(second?.recordVersion).toBe((first?.recordVersion ?? 0) + 1);
  });

  test('batchPut 同样补戳：两条记录各得唯一 id', async () => {
    defineGlobal('indexedDB', new IDBFactory());
    const db = new MediaDatabase();
    await db.init();
    await db.batchPut(STORE_NAMES.IMDB, [
      { key: 'movie::tt1', record: makeRecord() },
      { key: 'movie::tt2', record: makeRecord() },
    ]);
    const rows = await db.getAll(STORE_NAMES.IMDB);
    expect(rows).toHaveLength(2);
    const ids = rows.map((r) => r.record.id);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(MediaId.fromString(id ?? '')).not.toBeNull();
  });

  test('normalizeStoreRecord：合法 id 归一保留；非法值剔除（缺席合法）', () => {
    const base = {
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: {},
      schemaVersion: 2,
    };
    const good = normalizeStoreRecord({ ...base, id: '  abc-123  ' });
    expect(good.record.id).toBe('abc-123');

    expect(normalizeStoreRecord({ ...base, id: 42 }).record.id).toBeUndefined();
    expect(normalizeStoreRecord({ ...base, id: 'has space' }).record.id).toBeUndefined();
    expect(normalizeStoreRecord({ ...base, id: 'a'.repeat(65) }).record.id).toBeUndefined();
    expect(normalizeStoreRecord({ ...base }).record.id).toBeUndefined();
  });

  test('normalizeStoreRecord：primaryPlatform 仅采纳 KNOWN；sources 形状级校验（P4-2b）', () => {
    const base = {
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: {},
      schemaVersion: 2,
    };
    // 归一：trim + 小写；KNOWN 成员保留
    expect(
      normalizeStoreRecord({ ...base, primaryPlatform: '  IMDB ' }).record.primaryPlatform,
    ).toBe('imdb');
    // 未知平台 / 非字符串 → 剔除（缺席合法）
    expect(
      normalizeStoreRecord({ ...base, primaryPlatform: 'not-a-platform' }).record.primaryPlatform,
    ).toBeUndefined();
    expect(
      normalizeStoreRecord({ ...base, primaryPlatform: 42 }).record.primaryPlatform,
    ).toBeUndefined();
    // sources：非数组对象保留；数组/字符串剔除
    expect(
      normalizeStoreRecord({ ...base, sources: { title: { source: 'douban', at: 'x' } } }).record
        .sources,
    ).toBeDefined();
    expect(normalizeStoreRecord({ ...base, sources: ['nope'] }).record.sources).toBeUndefined();
    expect(normalizeStoreRecord({ ...base, sources: 'nope' }).record.sources).toBeUndefined();
  });
});
