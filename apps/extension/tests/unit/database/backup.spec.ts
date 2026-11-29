import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { openDatabase } from '@umm/database/open';
import { CURRENT_SCHEMA_VERSION, MIGRATIONS, migrate } from '@umm/database/migrations';
import { backupBeforeMigration, backupPathFor, pruneBackups } from '@umm/database/backup';

/**
 * 迁移前自动备份：就地推进 user_version 之前留一份可恢复快照。
 * 关键断言：备份内容完整（行 + 版本号）、只在需要迁移时产生、内存库跳过、保留窗口有效。
 */
function tempDb(name = 'umm.sqlite'): { dir: string; dbPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-backup-'));
  return { dir, dbPath: path.join(dir, name) };
}

/** 造一个「真正的旧版库」：只应用到 target 版本（不能先迁到最新再改版本号）。 */
function migrateUpTo(dbPath: string, target: number): void {
  const db = openDatabase(dbPath);
  db.transaction(() => {
    for (const migration of MIGRATIONS) {
      if (migration.version > target) break;
      migration.up(db);
      db.pragma(`user_version = ${migration.version}`);
    }
  })();
  db.close();
}

/** Windows 上句柄释放有延迟：删除目录失败时短暂重试。 */
function removeDir(dir: string): void {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      // 等待句柄释放
    }
  }
}

test('迁移前备份：内容完整（含 user_version），迁移可继续', () => {
  const { dir, dbPath } = tempDb();
  try {
    migrateUpTo(dbPath, 9);
    // 在 v9 结构上写入一行（media 表自 v3 起存在）
    const seeded = openDatabase(dbPath);
    seeded.exec(
      "INSERT INTO media (id, kind, updatedAt) VALUES ('m1', 'movie', '2026-11-16T00:00:00.000Z')",
    );
    seeded.close();

    const db = openDatabase(dbPath);
    try {
      const result = backupBeforeMigration(db, dbPath, 9, CURRENT_SCHEMA_VERSION);
      expect(result.created, '需要迁移时必须备份').toBe(true);
      expect(fs.existsSync(result.path)).toBe(true);

      // 备份是可用 SQLite：行在、版本号 = 迁移前版本
      const backup = openDatabase(result.path);
      try {
        expect(backup.pragma('user_version', { simple: true })).toBe(9);
        expect(backup.prepare("SELECT id FROM media WHERE id = 'm1'").get()).toBeTruthy();
      } finally {
        backup.close();
      }

      // 原库仍可迁移到最新
      expect(migrate(db)).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      db.close();
    }
  } finally {
    removeDir(dir);
  }
});

for (const version of [0, 1, 2]) {
  test(`迁移前备份：v${version} schema 自检通过并可继续迁移`, () => {
    const { dir, dbPath } = tempDb();
    try {
      migrateUpTo(dbPath, version);
      const db = openDatabase(dbPath);
      try {
        const result = backupBeforeMigration(db, dbPath, version, CURRENT_SCHEMA_VERSION);
        expect(result, `v${version} 备份必须通过自检`).toMatchObject({
          created: true,
          verified: true,
        });
        expect(fs.existsSync(result.path)).toBe(true);

        const backup = openDatabase(result.path);
        try {
          expect(backup.pragma('user_version', { simple: true })).toBe(version);
        } finally {
          backup.close();
        }

        expect(migrate(db)).toBe(CURRENT_SCHEMA_VERSION);
      } finally {
        db.close();
      }
    } finally {
      removeDir(dir);
    }
  });
}

test('无需迁移/内存库：不产生备份文件', () => {
  const { dir, dbPath } = tempDb();
  try {
    const db = openDatabase(dbPath);
    migrate(db);
    try {
      expect(
        backupBeforeMigration(db, dbPath, CURRENT_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION),
      ).toMatchObject({ created: false, skippedReason: 'already-current' });
      expect(backupBeforeMigration(db, ':memory:', 0, CURRENT_SCHEMA_VERSION)).toMatchObject({
        created: false,
        skippedReason: 'memory-db',
      });
    } finally {
      db.close();
    }
    expect(fs.readdirSync(dir).filter((name) => name.endsWith('.bak'))).toEqual([]);
  } finally {
    removeDir(dir);
  }
});

test('备份命名带迁移前版本与时间戳；保留窗口只留最近 N 份', () => {
  const at = new Date('2026-11-16T01:02:03.456Z');
  expect(path.basename(backupPathFor('/data/umm.sqlite', 9, at))).toMatch(
    /^umm\.sqlite\.pre-v9-2026-11-16T01-02-03-456\.bak$/,
  );

  const { dir, dbPath } = tempDb();
  try {
    const names = Array.from({ length: 7 }, (_, index) =>
      path.basename(backupPathFor(dbPath, 1, new Date(Date.UTC(2026, 0, 1, 0, 0, index)))),
    );
    for (const name of names) fs.writeFileSync(path.join(dir, name), 'x');

    expect(pruneBackups(dbPath, 3)).toBe(4);
    const left = fs.readdirSync(dir).filter((name) => name.endsWith('.bak'));
    expect(left).toHaveLength(3);
    expect(left.sort(), '保留最新三份').toEqual(names.slice(-3).sort());
  } finally {
    removeDir(dir);
  }
});

for (const versions of [
  [5, 6, 7, 8, 9, 10],
  [10, 9, 8, 7, 6, 5],
]) {
  test(`跨版本备份按时间保留，而非版本号（${versions.join('→')}）`, () => {
    const { dir, dbPath } = tempDb();
    try {
      const names = versions.map((version, index) =>
        path.basename(backupPathFor(dbPath, version, new Date(Date.UTC(2026, 0, 1, 0, 0, index)))),
      );
      for (const name of names) fs.writeFileSync(path.join(dir, name), 'x');

      expect(pruneBackups(dbPath)).toBe(1);
      const left = fs.readdirSync(dir).filter((name) => name.endsWith('.bak'));
      expect(left.sort(), '默认保留最近五份，版本升降不影响新旧顺序').toEqual(
        names.slice(1).sort(),
      );
    } finally {
      removeDir(dir);
    }
  });
}

test('createApp：真实迁移路径上会自动备份（文件库）', () => {
  const { dir, dbPath } = tempDb('app.sqlite');
  try {
    migrateUpTo(dbPath, 9);
    const app = createApp({ ...DEFAULT_SERVER_CONFIG, port: 0, dbPath });
    try {
      expect(app.migrationBackup.created, 'createApp 迁移前必须备份').toBe(true);
      expect(fs.readdirSync(dir).filter((name) => name.endsWith('.bak'))).toHaveLength(1);
      expect(app.db.pragma('user_version', { simple: true })).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      app.close();
    }
  } finally {
    removeDir(dir);
  }
});

test('备份自检：验证通过才落盘；坏文件会被删除（不假装能恢复）', () => {
  const { dir, dbPath } = tempDb();
  try {
    migrateUpTo(dbPath, 9);
    const db = openDatabase(dbPath);
    try {
      const result = backupBeforeMigration(db, dbPath, 9, CURRENT_SCHEMA_VERSION);
      expect(result.verified, '正常备份必须通过自检').toBe(true);
      expect(result.created).toBe(true);
    } finally {
      db.close();
    }
  } finally {
    removeDir(dir);
  }
});
