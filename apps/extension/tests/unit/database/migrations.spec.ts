import { test, expect } from '@playwright/test';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from '@umm/database/open';
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  SchemaDowngradeError,
  ensureRecordTable,
  migrate,
} from '@umm/database/migrations';

test.describe('SQLite 迁移（@umm/database · P5-1；v2 类型多表 · v3 media 主体 · v4 marks · 2026-10-16）', () => {
  test('fresh 初始化：user_version 推进到 CURRENT_SCHEMA_VERSION；旧单表不复存在', () => {
    const db = openDatabase(':memory:');
    expect(db.pragma('user_version', { simple: true }) as number).toBe(0);
    const v = migrate(db);
    expect(v).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(11);

    // v2 起：无全局 records 单表——「平台×类型」表按需（upsert 时幂等建表）出现。
    // v3 起：media 主体表 + provider 关联表随迁移建出（ADR-031 D1）。
    // v4 起：marks 标注层两表随迁移建出（ADR-032 D5）。
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{
        name: string;
      }>
    ).map((t) => t.name);
    expect(tables).not.toContain('records');
    const mediaColumns = (
      db.prepare('PRAGMA table_info(media)').all() as Array<{ name: string }>
    ).map((column) => column.name);
    expect(mediaColumns).toContain('seasons');
    expect(tables.filter((n) => !n.startsWith('sqlite_%')).sort()).toEqual([
      'mark_links',
      'mark_operation',
      'marks',
      'media',
      'media_operation',
      'media_provider_link',
    ]);
    db.close();
  });

  test('幂等：重复 migrate 不推进版本', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    expect(migrate(db)).toBe(CURRENT_SCHEMA_VERSION);
    db.close();
  });

  test('旧版升级（Phase 9 登记义务）：v1 单表 → v2 类型多表，保数据 + rating 整数化', () => {
    const db = openDatabase(':memory:');
    // 构造 v1 遗留库：只跑 v1 迁移 + 手工戳 user_version（旧单表形状）。
    MIGRATIONS[0]!.up(db);
    db.pragma('user_version = 1');
    const insert = db.prepare(
      `INSERT INTO records (store, key, url, status, rating, updatedAt, linkedIds)
       VALUES (?, ?, ?, ?, ?, ?, '{}')`,
    );
    insert.run(
      'douban_records',
      'movie::1292052',
      'https://movie.douban.com/subject/1292052/',
      2,
      9.5, // 半档遗留值 → 整数化 10
      '2026-01-01T00:00:00.000Z',
    );
    insert.run(
      'douban_records',
      'tv::111',
      'https://movie.douban.com/subject/111/',
      3,
      8.5, // → 9
      '2026-01-02T00:00:00.000Z',
    );
    insert.run(
      'imdb_records',
      'movie::tt1',
      'https://www.imdb.com/title/tt1/',
      1,
      7,
      '2026-01-03T00:00:00.000Z',
    );

    // v1 → v4：逐级应用（v2 类型多表 + v3 media 主体 + v4 marks 追加）。
    expect(migrate(db)).toBe(11);
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{
        name: string;
      }>
    ).map((t) => t.name);
    expect(tables).toContain('douban_movie');
    expect(tables).toContain('douban_tv');
    expect(tables).toContain('imdb_movie');
    expect(tables).toContain('media');
    expect(tables).toContain('media_provider_link');
    expect(tables).toContain('marks');
    expect(tables).toContain('mark_links');
    expect(tables).not.toContain('records');

    const doubanMovie = db
      .prepare('SELECT key, rating, recordVersion FROM douban_movie ORDER BY key')
      .all() as Array<{ key: string; rating: number; recordVersion: number | null }>;
    expect(doubanMovie).toEqual([{ key: 'movie::1292052', rating: 10, recordVersion: null }]);
    const doubanTv = db.prepare('SELECT rating FROM douban_tv').get() as { rating: number };
    expect(doubanTv.rating).toBe(9);
    const imdbMovie = db.prepare('SELECT rating FROM imdb_movie').get() as { rating: number };
    expect(imdbMovie.rating).toBe(7);
    db.close();
  });

  test('v2 → v4 升级：media/marks 新表追加且为空（存量派生表行不搬迁，ADR-031/032）', () => {
    const db = openDatabase(':memory:');
    MIGRATIONS[0]!.up(db);
    MIGRATIONS[1]!.up(db);
    db.pragma('user_version = 2');
    // v2 态派生表已有存量行——v3/v4 不得触碰。（派生表按需建表：空 records 不产表，
    // 故显式 ensure 后再种一行，模拟 v2 稳态。）
    ensureRecordTable(db, 'douban_movie');
    db.prepare(
      `INSERT INTO douban_movie (key, id, url, status, rating, updatedAt, linkedIds)
       VALUES ('movie::1', 'id-1', 'https://movie.douban.com/subject/1/', 2, 8, '2026-01-01T00:00:00.000Z', '{}')`,
    ).run();

    expect(migrate(db)).toBe(11);

    const mediaCount = db.prepare('SELECT COUNT(*) c FROM media').get() as { c: number };
    expect(mediaCount.c).toBe(0);
    const linkCount = db.prepare('SELECT COUNT(*) c FROM media_provider_link').get() as {
      c: number;
    };
    expect(linkCount.c).toBe(0);
    const doubanMovie = db.prepare('SELECT COUNT(*) c FROM douban_movie').get() as { c: number };
    expect(doubanMovie.c).toBe(1); // 存量原样
    // 唯一索引随建表落位（(platform, providerId)）。
    const idx = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_mpl_provider'")
      .get() as { name: string } | undefined;
    expect(idx?.name).toBe('idx_mpl_provider');
    db.close();
  });

  test('v3 → v4 升级：marks 两张新表追加且为空（ADR-032 D5）', () => {
    const db = openDatabase(':memory:');
    MIGRATIONS[0]!.up(db);
    MIGRATIONS[1]!.up(db);
    MIGRATIONS[2]!.up(db);
    db.pragma('user_version = 3');
    // v3 稳态已有 media 行——v4 不得触碰。
    db.prepare(
      `INSERT INTO media (id, kind, status, rating, genres, locked, updatedAt)
       VALUES ('m-1', 'movie', 2, 10, '[]', 0, '2026-01-01T00:00:00.000Z')`,
    ).run();

    expect(migrate(db)).toBe(11);

    const marksCount = db.prepare('SELECT COUNT(*) c FROM marks').get() as { c: number };
    expect(marksCount.c).toBe(0);
    const linkCount = db.prepare('SELECT COUNT(*) c FROM mark_links').get() as { c: number };
    expect(linkCount.c).toBe(0);
    const mediaCount = db.prepare('SELECT COUNT(*) c FROM media').get() as { c: number };
    expect(mediaCount.c).toBe(1); // 存量 media 原样
    const idx = db
      .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_mark_links_mark'")
      .get() as { name: string } | undefined;
    expect(idx?.name).toBe('idx_mark_links_mark');
    db.close();
  });

  test('旧版升级守卫：不可派生的行拒绝迁移（禁止静默丢数据），版本不推进', () => {
    const db = openDatabase(':memory:');
    MIGRATIONS[0]!.up(db);
    db.pragma('user_version = 1');
    db.prepare(
      `INSERT INTO records (store, key, url, status, rating, updatedAt, linkedIds)
       VALUES ('douban_records', 'no-separator-key', 'https://x/', 0, 0, '2026-01-01T00:00:00.000Z', '{}')`,
    ).run();

    expect(() => migrate(db)).toThrow(/cannot derive table/);
    expect(db.pragma('user_version', { simple: true }) as number).toBe(1);
    db.close();
  });

  test('文件库 pragma：WAL + busy_timeout 生效（:memory: 不适用 WAL）', () => {
    const file = path.join(os.tmpdir(), `umm-db-poc-${Date.now()}.sqlite`);
    const db = openDatabase(file);
    try {
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(db.pragma('busy_timeout', { simple: true })).toBe(2500);
    } finally {
      db.close();
      for (const suffix of ['', '-wal', '-shm']) {
        fs.rmSync(`${file}${suffix}`, { force: true });
      }
    }
  });

  test('v6：seasons 必须是 JSON 数组（直接 SQL 写入/更新被触发器拒绝）', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    const insert = db.prepare(
      'INSERT INTO media (id, kind, updatedAt, seasons) VALUES (?, ?, ?, ?)',
    );
    expect(() => insert.run('m-valid', 'tv', '2026-11-15T00:00:00.000Z', '[]')).not.toThrow();
    expect(() => insert.run('m-bad', 'tv', '2026-11-15T00:00:00.000Z', '{not-json')).toThrow(
      /media\.seasons must be a JSON array/,
    );
    expect(() => insert.run('m-obj', 'tv', '2026-11-15T00:00:00.000Z', '{}')).toThrow(
      /media\.seasons must be a JSON array/,
    );
    const update = db.prepare('UPDATE media SET seasons = ? WHERE id = ?');
    expect(() => update.run('"text"', 'm-valid')).toThrow(/media\.seasons must be a JSON array/);
    expect(() => update.run('[{"number":1,"episodeCount":3}]', 'm-valid')).not.toThrow();
    db.close();
  });

  test('v11：seasons 业务不变量（季号/集号唯一、集数覆盖、总集数上限）', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    const insert = db.prepare(
      'INSERT INTO media (id, kind, updatedAt, seasons) VALUES (?, ?, ?, ?)',
    );
    const at = '2026-11-15T00:00:00.000Z';
    const season = (number: number, episodeCount: number, episodes?: unknown) =>
      JSON.stringify([{ number, episodeCount, ...(episodes ? { episodes } : {}) }]);

    expect(() => insert.run('m-ok', 'tv', at, season(1, 2))).not.toThrow();
    expect(() =>
      insert.run(
        'm-dup-season',
        'tv',
        at,
        JSON.stringify([
          { number: 1, episodeCount: 1 },
          { number: 1, episodeCount: 1 },
        ]),
      ),
    ).toThrow(/media\.seasons violates invariants/);
    expect(() =>
      insert.run('m-bad-count', 'tv', at, season(1, 1, [{ number: 1 }, { number: 2 }])),
    ).toThrow(/media\.seasons violates invariants/);
    expect(() =>
      insert.run('m-dup-episode', 'tv', at, season(1, 2, [{ number: 1 }, { number: 1 }])),
    ).toThrow(/media\.seasons violates invariants/);

    const tooMany = JSON.stringify(
      Array.from({ length: 100 }, (_, index) => ({ number: index + 1, episodeCount: 201 })),
    );
    expect(() => insert.run('m-too-many', 'tv', at, tooMany)).toThrow(
      /media\.seasons violates invariants/,
    );
    // 直接 UPDATE 也被拦
    const update = db.prepare('UPDATE media SET seasons = ? WHERE id = ?');
    expect(() =>
      update.run(
        JSON.stringify([
          { number: 1, episodeCount: 1 },
          { number: 1, episodeCount: 1 },
        ]),
        'm-ok',
      ),
    ).toThrow(/media\.seasons violates invariants/);
    db.close();
  });

  test('降级保护：库版本高于代码版本时 fail-closed（不静默继续读写）', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    // 模拟「回退到旧版应用」或「误开新版本创建的库」
    db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION + 3}`);
    let caught: unknown;
    try {
      migrate(db);
    } catch (err) {
      caught = err;
    }
    expect(caught, '必须抛错而不是静默返回').toBeInstanceOf(SchemaDowngradeError);
    expect((caught as SchemaDowngradeError).databaseVersion).toBe(CURRENT_SCHEMA_VERSION + 3);
    expect((caught as SchemaDowngradeError).codeVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect((caught as Error).message).toMatch(/newer than this build/);
    // fail-closed 不得偷偷改版本号
    expect(db.pragma('user_version', { simple: true })).toBe(CURRENT_SCHEMA_VERSION + 3);
    // 现有数据表结构未被破坏（仍可读）
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'media'").get(),
    ).toBeTruthy();
    db.close();
  });

  test('降级保护：版本相等/更低时正常（不误伤常规路径）', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db), 'fresh 库照常迁移').toBe(CURRENT_SCHEMA_VERSION);
    expect(migrate(db), '重复调用幂等').toBe(CURRENT_SCHEMA_VERSION);
    db.close();
  });
});
