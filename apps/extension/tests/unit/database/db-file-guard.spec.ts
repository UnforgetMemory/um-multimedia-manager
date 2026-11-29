import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertUsableDbFile,
  CorruptDatabaseFileError,
  EmptyDatabaseFileError,
  inspectDbFile,
} from '@umm/database/db-file-guard';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';

/**
 * 数据库文件体检。
 *
 * 发现路径：探针实测 SQLite 对**0 字节文件**会静默初始化为空库（不报错）。于是用户
 * 误截断库文件、或从不完整的备份恢复时，应用照常启动，跑起来是一套全新空库 ——
 * 用户看到「收藏全没了」而程序毫无提示，还会在这个空库上继续推进 user_version。
 *
 * 非空垃圾文件本来就会抛 `SqliteError: file is not a database`（探针已验），
 * 所以真正需要补的就是「存在但 0 字节」这一个形状。
 */
function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'umm-guard-'));
}

function cleanup(dir: string): void {
  // Windows：SQLite 可能仍持有句柄，重试几次
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      /* 继续重试 */
    }
  }
}

/** 造一个真正可用的 SQLite 库文件（走 migrate 保证头合法）。 */
function makeRealDb(file: string): void {
  const db = openDatabase(file);
  try {
    migrate(db);
  } finally {
    db.close();
  }
}

test.describe('inspectDbFile', () => {
  test('文件不存在 → missing（首次部署的正常路径）', () => {
    const dir = tempDir();
    try {
      expect(inspectDbFile(path.join(dir, 'absent.sqlite'))).toEqual({ kind: 'missing' });
    } finally {
      cleanup(dir);
    }
  });

  test(':memory: 与 file: URI → memory（不碰文件系统）', () => {
    expect(inspectDbFile(':memory:')).toEqual({ kind: 'memory' });
    expect(inspectDbFile('')).toEqual({ kind: 'memory' });
    expect(inspectDbFile('file::memory:?cache=shared')).toEqual({ kind: 'memory' });
  });

  test('0 字节文件 → empty（最危险：SQLite 会当空库）', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'zero.sqlite');
      fs.writeFileSync(file, '');
      expect(inspectDbFile(file)).toEqual({ kind: 'empty' });
    } finally {
      cleanup(dir);
    }
  });

  test('过小（<100 字节）→ too-small；魔数不符 → bad-magic', () => {
    const dir = tempDir();
    try {
      const small = path.join(dir, 'small.sqlite');
      fs.writeFileSync(small, 'SQLite format 3\0'); // 16 字节，头不完整
      expect(inspectDbFile(small)).toEqual({ kind: 'too-small' });

      const garbage = path.join(dir, 'garbage.sqlite');
      fs.writeFileSync(garbage, Buffer.alloc(200, 7));
      expect(inspectDbFile(garbage)).toEqual({ kind: 'bad-magic' });
    } finally {
      cleanup(dir);
    }
  });

  test('真实 SQLite 库 → ok', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'good.sqlite');
      makeRealDb(file);
      expect(inspectDbFile(file)).toEqual({ kind: 'ok' });
    } finally {
      cleanup(dir);
    }
  });
});

test.describe('assertUsableDbFile', () => {
  test('0 字节 → 抛 EmptyDatabaseFileError，且错误文案说明「数据丢失」与如何恢复', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'zero.sqlite');
      fs.writeFileSync(file, '');
      expect(() => assertUsableDbFile(file)).toThrow(EmptyDatabaseFileError);
      try {
        assertUsableDbFile(file);
      } catch (error) {
        const err = error as EmptyDatabaseFileError;
        expect(err.path).toBe(file);
        expect(err.message, '点明不是新库').toContain('数据丢失');
        expect(err.message, '给出恢复路径').toContain('备份');
        expect(err.message, '给出显式创建路径').toContain('删除该文件');
      }
    } finally {
      cleanup(dir);
    }
  });

  test('过小/损坏 → 抛 CorruptDatabaseFileError 并带上症状', () => {
    const dir = tempDir();
    try {
      const small = path.join(dir, 'small.sqlite');
      fs.writeFileSync(small, 'SQLite format 3\0');
      expect(() => assertUsableDbFile(small)).toThrow(CorruptDatabaseFileError);

      const garbage = path.join(dir, 'garbage.sqlite');
      fs.writeFileSync(garbage, Buffer.alloc(200, 7));
      try {
        assertUsableDbFile(garbage);
        throw new Error('应当抛错');
      } catch (error) {
        const err = error as CorruptDatabaseFileError;
        expect(err).toBeInstanceOf(CorruptDatabaseFileError);
        expect(err.state).toBe('bad-magic');
        expect(err.message).toContain('不是有效的 SQLite 数据库');
      }
    } finally {
      cleanup(dir);
    }
  });

  test('缺失 / :memory: / 真实库 → 放行（不抛）', () => {
    const dir = tempDir();
    try {
      expect(() => assertUsableDbFile(path.join(dir, 'absent.sqlite'))).not.toThrow();
      expect(() => assertUsableDbFile(':memory:')).not.toThrow();
      const good = path.join(dir, 'good.sqlite');
      makeRealDb(good);
      expect(() => assertUsableDbFile(good)).not.toThrow();
    } finally {
      cleanup(dir);
    }
  });
});

test.describe('openDatabase 的守卫接线', () => {
  test('0 字节文件：openDatabase 直接抛错，且**不会**把它初始化成空库', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'zero.sqlite');
      fs.writeFileSync(file, '');
      expect(() => openDatabase(file)).toThrow(EmptyDatabaseFileError);
      // 关键：文件仍应是 0 字节（没有被 SQLite 写成新库的 4096 字节头）
      expect(fs.statSync(file).size, '文件未被改写').toBe(0);
    } finally {
      cleanup(dir);
    }
  });

  test('缺失文件：正常创建（首次部署路径不能被守卫挡住）', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'fresh.sqlite');
      const db = openDatabase(file);
      try {
        migrate(db);
        expect(fs.statSync(file).size).toBeGreaterThan(0);
      } finally {
        db.close();
      }
    } finally {
      cleanup(dir);
    }
  });

  test('真实库：正常打开并保留原有数据（守卫不误伤）', () => {
    const dir = tempDir();
    try {
      const file = path.join(dir, 'good.sqlite');
      const first = openDatabase(file);
      try {
        migrate(first);
        first
          .prepare(
            `INSERT INTO media (id, kind, title, genres, status, rating, locked, updatedAt, recordVersion)
             VALUES ('m1', 'movie', '保留我', '[]', 0, 0, 0, '2026-11-16T00:00:00.000Z', 1)`,
          )
          .run();
      } finally {
        first.close();
      }

      const second = openDatabase(file);
      try {
        const row = second.prepare('SELECT title FROM media WHERE id = ?').get('m1') as {
          title: string;
        };
        expect(row.title, '数据仍在').toBe('保留我');
      } finally {
        second.close();
      }
    } finally {
      cleanup(dir);
    }
  });
});
