import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteRecordRepository } from '@umm/database/record-repository';
import { fromRow } from '@umm/database/record-rows';
import type { StoreRecordSnapshot } from '@umm/domain/record/store-record';
import { StoreRecord } from '@umm/domain/record/store-record';

function freshRepo() {
  const db = openDatabase(':memory:');
  migrate(db);
  return { db, repo: new SqliteRecordRepository(db) };
}

const baseSnapshot = (over: Partial<StoreRecordSnapshot> = {}): StoreRecordSnapshot => ({
  url: 'https://movie.douban.com/subject/1/',
  status: 0,
  rating: 0,
  updatedAt: '2026-10-09T00:00:00.000Z',
  linkedIds: {},
  ...over,
});

test.describe('SqliteRecordRepository（@umm/database · P5-1；类型多表 v2 · 2026-10-11）', () => {
  test('save → findByKey 往返：id/primaryPlatform/sources/JSON 列全保真', async () => {
    const { db, repo } = freshRepo();
    const record = StoreRecord.fresh('https://movie.douban.com/subject/1292052/')
      .markAsWatched()
      .updateRating(9)
      .withPrimaryPlatform('douban');
    await repo.save('douban', record);

    const got = await repo.findByKey('douban', 'movie::1292052');
    expect(got).not.toBeNull();
    expect(got?.status.isDone).toBe(true);
    expect(got?.rating.toNumber()).toBe(9);
    expect(got?.primaryPlatform?.toString()).toBe('douban');
    expect(got?.id?.toString()).toBe(record.id?.toString());
    expect(got?.recordVersion).toBe(1);
    db.close();
  });

  test('upsert：版本按当前行 +1（不信任调用方携带值），同键不增行；键前缀分派到类型表', () => {
    const { db, repo } = freshRepo();
    const v1 = repo.upsert('douban_records', 'movie::1', baseSnapshot({ recordVersion: 99 }));
    expect(v1).toBe(1); // 空库起点；调用方的 99 被忽略
    const v2 = repo.upsert('douban_records', 'movie::1', baseSnapshot());
    expect(v2).toBe(2);
    repo.upsert('douban_records', 'tv::9', baseSnapshot());

    const count = db.prepare('SELECT COUNT(*) c FROM douban_movie').get() as { c: number };
    expect(count.c).toBe(1);
    const tv = db.prepare('SELECT COUNT(*) c FROM douban_tv').get() as { c: number };
    expect(tv.c).toBe(1);
    db.close();
  });

  test('upsert：不可派生的键抛错（不静默落表）', () => {
    const { repo } = freshRepo();
    expect(() => repo.upsert('douban_records', 'no-separator', baseSnapshot())).toThrow(
      /Cannot derive table/,
    );
  });

  test('id 唯一索引（按表隔离）：同表非空重复被拒；NULL（遗留行）多行共存', () => {
    const { db, repo } = freshRepo();
    expect(() => {
      repo.upsert('douban_records', 'movie::a', baseSnapshot({ id: 'dup' }));
      repo.upsert('douban_records', 'movie::b', baseSnapshot({ id: 'dup' }));
    }).toThrow();

    repo.upsert('douban_records', 'movie::c', baseSnapshot());
    repo.upsert('douban_records', 'movie::d', baseSnapshot());
    const legacy = db.prepare('SELECT COUNT(*) c FROM douban_movie WHERE id IS NULL').get() as {
      c: number;
    };
    expect(legacy.c).toBe(2);
    db.close();
  });

  test('save：无法解析的 URL 抛错（与 app 适配器同语义）', async () => {
    const { db, repo } = freshRepo();
    await expect(
      repo.save('douban', StoreRecord.fresh('https://example.com/unknown/')),
    ).rejects.toThrow(/Cannot resolve storage key/);
    db.close();
  });

  test('record-rows：损坏/异形 JSON 容错（linkedIds → {}、sources → undefined）', () => {
    const snapshot = fromRow({
      store: 's',
      key: 'k',
      id: null,
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      comment: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: '{bad json',
      primaryPlatform: null,
      sources: '[1,2]',
      schemaVersion: null,
      recordVersion: null,
    });
    expect(snapshot.linkedIds).toEqual({});
    expect(snapshot.sources).toBeUndefined();
  });

  test('listTables：列举平台×类型表及行数', () => {
    const { repo } = freshRepo();
    expect(repo.listTables()).toEqual([]);
    repo.upsert('douban_records', 'movie::1', baseSnapshot());
    repo.upsert('douban_records', 'tv::1', baseSnapshot());
    repo.upsert('imdb_records', 'movie::tt1', baseSnapshot());
    expect(repo.listTables()).toEqual([
      { store: 'douban_movie', count: 1 },
      { store: 'douban_tv', count: 1 },
      { store: 'imdb_movie', count: 1 },
    ]);
  });

  test('syncStore：删除传播（跨类型表成立）+ 内容未变版本不动 + 空集清空', () => {
    const { db, repo } = freshRepo();
    repo.upsert('douban_records', 'movie::1', baseSnapshot());
    repo.upsert('douban_records', 'movie::2', baseSnapshot());
    repo.upsert('douban_records', 'tv::7', baseSnapshot());

    const r1 = repo.syncStore('douban_records', [
      { key: 'movie::1', record: baseSnapshot() },
      { key: 'movie::3', record: baseSnapshot() },
      { key: 'tv::7', record: baseSnapshot() },
    ]);
    expect(r1).toEqual({ accepted: 3, removed: 1, unchanged: 2 });
    const rows = db
      .prepare('SELECT key, recordVersion FROM douban_movie ORDER BY key')
      .all() as Array<{ key: string; recordVersion: number }>;
    expect(rows.map((row) => row.key)).toEqual(['movie::1', 'movie::3']);
    expect(rows[0]?.recordVersion).toBe(1);
    expect(rows[1]?.recordVersion).toBe(1);

    // 权威全集里不再含 tv → douban_tv 整表清空（未出现的类型表也走删除传播）。
    const r2 = repo.syncStore('douban_records', [
      { key: 'movie::3', record: baseSnapshot({ status: 1 }) },
    ]);
    expect(r2).toEqual({ accepted: 1, removed: 2, unchanged: 0 });
    const tvLeft = db.prepare('SELECT COUNT(*) c FROM douban_tv').get() as { c: number };
    expect(tvLeft.c).toBe(0);
    const changed = db
      .prepare("SELECT recordVersion FROM douban_movie WHERE key = 'movie::3'")
      .get() as { recordVersion: number };
    expect(changed.recordVersion).toBe(2);

    const r3 = repo.syncStore('douban_records', []);
    expect(r3).toEqual({ accepted: 0, removed: 1, unchanged: 0 });
    const left = db.prepare('SELECT COUNT(*) c FROM douban_movie').get() as { c: number };
    expect(left.c).toBe(0);
    db.close();
  });

  test('syncStore：不可派生的键抛错（整批拒绝，不静默丢行）', () => {
    const { repo } = freshRepo();
    expect(() =>
      repo.syncStore('douban_records', [{ key: 'bad-key', record: baseSnapshot() }]),
    ).toThrow(/Cannot derive table/);
  });
});
