import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listBackupsFor } from '@umm/server/restore-cli';

/**
 * `db:restore` CLI 的可测部分。
 *
 * 为什么要有这些用例（X149）：`DatabaseCorruptError` 让用户「从迁移前备份恢复」，
 * 但此前没有命令能做。CLI 补上后，**它的参数解析与备份发现必须可测**——否则
 * 用户在最需要它的时刻（库已损坏）遇到的是一个行为不确定的命令。
 *
 * 恢复主流程（planRestore/applyRestore）的测试在 `database/restore.spec.ts`；
 * 这里钉 CLI 自己的边界：怎么找备份、空目录怎么办、排序是否「新的在前」。
 */

function tempDir(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-restore-cli-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }),
  };
}

/** 造一个空的「备份」文件（listBackupsFor 只看文件名，不读内容）。 */
function touch(file: string): void {
  fs.writeFileSync(file, '');
}

test.describe('listBackupsFor', () => {
  test('只列出 <库名>.pre-v*.bak，按新的在前排序', () => {
    const { dir, cleanup } = tempDir();
    try {
      const dbPath = path.join(dir, 'umm.sqlite');
      touch(path.join(dir, 'umm.sqlite.pre-v9-2026-01-01T00-00-00-000.bak'));
      touch(path.join(dir, 'umm.sqlite.pre-v10-2026-06-01T00-00-00-000.bak'));
      touch(path.join(dir, 'umm.sqlite.pre-v11-2026-11-01T00-00-00-000.bak'));
      // 干扰项：其他库的备份、非 .bak、名称前缀相似但不匹配
      touch(path.join(dir, 'other.sqlite.pre-v11-2026-11-01T00-00-00-000.bak'));
      touch(path.join(dir, 'umm.sqlite.pre-v11-2026-11-01T00-00-00-000.txt'));
      touch(path.join(dir, 'umm.sqlite.corrupt-2026-11-01T00-00-00-000'));

      const backups = listBackupsFor(dbPath).map((file) => path.basename(file));
      expect(backups).toHaveLength(3);
      // 新的在前：v11 时间最晚。排序依据必须是**文件名时间戳**而非文件系统 mtime：
      // 同一轮迁移连续落盘时 mtime 可撞同一毫秒（Windows 首次全量跑已实测命中），
      // 撞车后退回名字升序会把 pre-v10 排到 pre-v11 前面。这里把三者 mtime 强制设为
      // 同一时刻，钉死「与文件系统时间戳无关」这一确定性。
      const sameMtime = new Date('2026-12-01T00:00:00Z');
      for (const name of [
        'umm.sqlite.pre-v9-2026-01-01T00-00-00-000.bak',
        'umm.sqlite.pre-v10-2026-06-01T00-00-00-000.bak',
        'umm.sqlite.pre-v11-2026-11-01T00-00-00-000.bak',
      ]) {
        fs.utimesSync(path.join(dir, name), sameMtime, sameMtime);
      }
      expect(backups[0]).toContain('pre-v11');
      expect(backups[1]).toContain('pre-v10');
      expect(backups[2]).toContain('pre-v9');
    } finally {
      cleanup();
    }
  });

  test('目录不存在 → 空数组（不抛错，CLI 才能给出友好提示）', () => {
    const backups = listBackupsFor(path.join(os.tmpdir(), 'umm-no-such-dir-xyz', 'db.sqlite'));
    expect(backups).toEqual([]);
  });

  test('目录存在但没有备份 → 空数组', () => {
    const { dir, cleanup } = tempDir();
    try {
      expect(listBackupsFor(path.join(dir, 'umm.sqlite'))).toEqual([]);
    } finally {
      cleanup();
    }
  });

  test('返回绝对路径（CLI 直接打印给用户，路径必须可直接复制使用）', () => {
    const { dir, cleanup } = tempDir();
    try {
      touch(path.join(dir, 'umm.sqlite.pre-v11-2026-11-01T00-00-00-000.bak'));
      const backups = listBackupsFor(path.join(dir, 'umm.sqlite'));
      expect(backups).toHaveLength(1);
      expect(path.isAbsolute(backups[0]!)).toBe(true);
      expect(fs.existsSync(backups[0]!)).toBe(true);
    } finally {
      cleanup();
    }
  });
});
