import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backupPathFor, pruneBackups } from '@umm/database/backup';
import { createApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';

/**
 * 备份保留策略必须在**每次启动**生效，而不只在新生成备份时。
 *
 * 发现路径：探针造 8 份旧备份后按启动逻辑走一遍，发现——库已是最新版 ⇒ 不迁移 ⇒
 * `pruneBackups` 根本没被调用 ⇒ 备份无限累积。`UMM_SERVER_BACKUP_KEEP` 形同虚设
 * （用户以为只留 5 份）。备份是整库快照，长期堆积会吃掉可观磁盘。
 */
function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'umm-prune-'));
}

function backupFiles(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.bak'))
    .sort();
}

/** 造 `count` 份旧备份（不同时间戳 → 文件名可排序）。 */
function seedBackups(dbPath: string, count: number): void {
  for (let index = 0; index < count; index += 1) {
    const at = new Date(Date.UTC(2026, 0, 1 + index));
    fs.writeFileSync(backupPathFor(dbPath, 3, at), 'snapshot');
  }
}

test.describe('启动时的备份清理', () => {
  test('库已是最新版（不迁移）时，旧备份同样被裁到 backupKeepCount', async () => {
    const dir = tempDir();
    const dbPath = path.join(dir, 'umm.sqlite');
    try {
      // 先把库建到当前 schema 版本，保证 createApp 不会再迁移
      const seeded = openDatabase(dbPath);
      migrate(seeded);
      seeded.close();
      seedBackups(dbPath, 8);
      expect(backupFiles(dir), '前置：8 份旧备份').toHaveLength(8);

      const app = createApp({ ...DEFAULT_SERVER_CONFIG, dbPath, port: 0, webDir: dir });
      try {
        // 默认 backupKeepCount = 5
        expect(backupFiles(dir), '启动后裁到 5 份').toHaveLength(5);
        expect(app.migrationBackup.created, '本次并未迁移（证明清理不依赖迁移）').toBe(false);
      } finally {
        app.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('backupKeepCount=1：只留最新一份；=100 时不动', async () => {
    for (const [keep, expected] of [
      [1, 1],
      [100, 6],
    ] as const) {
      const dir = tempDir();
      const dbPath = path.join(dir, 'umm.sqlite');
      try {
        const seeded = openDatabase(dbPath);
        migrate(seeded);
        seeded.close();
        seedBackups(dbPath, 6);

        const app = createApp({
          ...DEFAULT_SERVER_CONFIG,
          dbPath,
          port: 0,
          webDir: dir,
          backupKeepCount: keep,
        });
        try {
          expect(backupFiles(dir), `keep=${keep}`).toHaveLength(expected);
        } finally {
          app.close();
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test('保留的是**最新**的备份（按文件名时间戳排序）', async () => {
    const dir = tempDir();
    const dbPath = path.join(dir, 'umm.sqlite');
    try {
      const seeded = openDatabase(dbPath);
      migrate(seeded);
      seeded.close();
      seedBackups(dbPath, 5);

      const app = createApp({
        ...DEFAULT_SERVER_CONFIG,
        dbPath,
        port: 0,
        webDir: dir,
        backupKeepCount: 2,
      });
      try {
        const kept = backupFiles(dir);
        expect(kept).toHaveLength(2);
        // 时间戳递增 → 最后两份是最新的（2026-01-04 / 01-05）
        expect(kept.at(-1)).toContain('2026-01-05');
        expect(kept.at(-2)).toContain('2026-01-04');
      } finally {
        app.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('pruneBackups 本身：无备份/恰好等于 keep 时不删（边界）', () => {
    const dir = tempDir();
    const dbPath = path.join(dir, 'umm.sqlite');
    try {
      expect(pruneBackups(dbPath, 5), '无备份').toBe(0);
      seedBackups(dbPath, 5);
      expect(pruneBackups(dbPath, 5), '恰好 5 份不删').toBe(0);
      expect(backupFiles(dir)).toHaveLength(5);
      expect(pruneBackups(dbPath, 4), '多一份删一份').toBe(1);
      expect(backupFiles(dir)).toHaveLength(4);
      // keepCount < 1 视为「不清理」而非「全删」（措辞：备份宁多勿少）
      expect(pruneBackups(dbPath, 0)).toBe(0);
      expect(backupFiles(dir)).toHaveLength(4);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
