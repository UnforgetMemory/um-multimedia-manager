import { test, expect } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertDatabaseIntegrity,
  DatabaseCorruptError,
  INTEGRITY_MODES,
  parseIntegrityMode,
} from '@umm/database/integrity';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';

/**
 * 启动时的**页级**完整性检查。
 *
 * 探针实测（X134）：文件头合法但页内容损坏的库，`new Database(file)` **能正常打开、
 * 不报错**；只有 `PRAGMA quick_check` / `integrity_check` 才会发现（抛
 * `SqliteError: database disk image is malformed`）。健康库上这两条都是 **1–2ms**
 * （5000 行实测）——与 §127「大库耗时可观所以暂缓」的猜测相反。
 *
 * 放着不管的后果：服务启动成功，然后把损坏库当正常库迁移/写入，损坏被扩散进备份，
 * 用户最后看到的是某个接口 500，而不是「库损坏了，请从备份恢复」。
 */
function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'umm-integrity-'));
}

function cleanup(dir: string): void {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      /* Windows：SQLite 句柄可能未释放 */
    }
  }
}

/** 建一个健康的、有数据的库并落盘（检查点后清掉 wal/shm，避免掩盖损坏）。 */
function makeHealthyDb(file: string, rows = 200): void {
  const db = openDatabase(file);
  try {
    migrate(db);
    const insert = db.prepare(
      `INSERT INTO media (id, kind, title, genres, status, rating, locked, updatedAt, recordVersion)
       VALUES (?, 'movie', ?, '[]', 0, 0, 0, '2026-11-16T00:00:00.000Z', 1)`,
    );
    db.transaction(() => {
      for (let index = 0; index < rows; index += 1) insert.run(`m-${index}`, `电影 ${index}`);
    })();
    db.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
  for (const suffix of ['-wal', '-shm']) {
    try {
      fs.rmSync(file + suffix, { force: true });
    } catch {
      /* ignore */
    }
  }
}

/** 把第 2 个页涂成 0xFF（保留文件头 ⇒ 仍能被 SQLite 打开）。 */
function damageSecondPage(file: string): void {
  const buffer = fs.readFileSync(file);
  expect(buffer.length, '文件至少要两页').toBeGreaterThan(8192);
  buffer.fill(0xff, 4096, 8192);
  fs.writeFileSync(file, buffer);
}

test.describe('parseIntegrityMode', () => {
  test('缺省 → quick；三个合法值；空串与非法值抛错（不静默回退）', () => {
    expect(parseIntegrityMode(undefined)).toBe('quick');
    for (const mode of INTEGRITY_MODES) expect(parseIntegrityMode(mode)).toBe(mode);
    expect(() => parseIntegrityMode('')).toThrow(RangeError);
    expect(() => parseIntegrityMode('   ')).toThrow(RangeError);
    expect(() => parseIntegrityMode('QUICK')).toThrow(/expected one of/);
    expect(() => parseIntegrityMode('full-check')).toThrow(RangeError);
  });
});

test.describe('assertDatabaseIntegrity', () => {
  test('健康库通过，且返回耗时（当前规模应为毫秒级）', () => {
    const dir = tempDir();
    const file = path.join(dir, 'ok.sqlite');
    try {
      makeHealthyDb(file);
      const db = openDatabase(file);
      try {
        const result = assertDatabaseIntegrity(db, 'quick', file);
        expect(result.skipped).toBe(false);
        expect(result.mode).toBe('quick');
        expect(result.elapsedMs, '健康库检查应很快').toBeLessThan(2000);
        // full 模式同样通过
        expect(() => assertDatabaseIntegrity(db, 'full', file)).not.toThrow();
      } finally {
        db.close();
      }
    } finally {
      cleanup(dir);
    }
  });

  test('损坏库：SQLite 能打开，但检查抛 DatabaseCorruptError（这就是本检查的意义）', () => {
    const dir = tempDir();
    const file = path.join(dir, 'bad.sqlite');
    try {
      makeHealthyDb(file);
      damageSecondPage(file);

      // 先证明：损坏库**能被打开**——「打开成功」不等于「库健康」
      const raw = new Database(file);
      raw.close();

      const db = openDatabase(file);
      try {
        expect(() => assertDatabaseIntegrity(db, 'quick', file), 'quick 必须检出页级损坏').toThrow(
          DatabaseCorruptError,
        );
        expect(() => assertDatabaseIntegrity(db, 'full', file), 'full 同样检出').toThrow(
          DatabaseCorruptError,
        );
      } finally {
        try {
          db.close();
        } catch {
          /* 损坏库关闭可能抛错 */
        }
      }
    } finally {
      cleanup(dir);
    }
  });

  test('错误文案给出恢复路径（备份文件名模式 + 重建选项）', () => {
    const dir = tempDir();
    const file = path.join(dir, 'bad2.sqlite');
    try {
      makeHealthyDb(file);
      damageSecondPage(file);
      const db = openDatabase(file);
      try {
        assertDatabaseIntegrity(db, 'quick', file);
        throw new Error('应当抛错');
      } catch (error) {
        const corrupt = error as DatabaseCorruptError;
        expect(corrupt).toBeInstanceOf(DatabaseCorruptError);
        expect(corrupt.mode, '记录用的是哪个模式').toBe('quick');
        expect(corrupt.message, '点明可能原因').toContain('损坏');
        expect(corrupt.message, '指向迁移前备份').toContain('.pre-v');
        expect(corrupt.message, '也给出重建选项').toContain('删除库文件');
        expect(corrupt.detail.length, '带上 SQLite 的原始判定').toBeGreaterThan(0);
      } finally {
        try {
          db.close();
        } catch {
          /* ignore */
        }
      }
    } finally {
      cleanup(dir);
    }
  });

  test('off 与 :memory: 库跳过检查（不误伤测试路径）', () => {
    const memory = openDatabase(':memory:');
    try {
      expect(assertDatabaseIntegrity(memory, 'quick', ':memory:')).toMatchObject({
        skipped: true,
        elapsedMs: 0,
      });
      expect(assertDatabaseIntegrity(memory, 'off', ':memory:').skipped).toBe(true);
    } finally {
      memory.close();
    }

    const dir = tempDir();
    const file = path.join(dir, 'skip.sqlite');
    try {
      makeHealthyDb(file, 10);
      const db = openDatabase(file);
      try {
        expect(assertDatabaseIntegrity(db, 'off', file).skipped, 'off 模式跳过').toBe(true);
      } finally {
        db.close();
      }
    } finally {
      cleanup(dir);
    }
  });
});
