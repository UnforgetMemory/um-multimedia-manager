import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRestore, asidePathFor, planRestore } from '@umm/database/restore';
import { backupBeforeMigration } from '@umm/database/backup';
import { openDatabase } from '@umm/database/open';
import { CURRENT_SCHEMA_VERSION, migrate } from '@umm/database/migrations';

/** 仓库根：子进程里 require('better-sqlite3') 需要从根 node_modules 解析。 */
const REPO_ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));

/**
 * 从迁移前备份恢复。
 *
 * 背景（X149）：`DatabaseCorruptError` 会告诉用户「请从迁移前备份恢复」，但此前
 * **没有任何命令能做到**——只能手动拷文件，且不知道要先停服、要保留原库、要验证。
 * 这里钉住恢复路径的三条纪律：
 * 1. **绝不删除原库**（改名保留，留证据）；
 * 2. **备份只复制不移动**（失败可重试、原备份不丢）；
 * 3. **恢复后必须验证**（能开 + 完整性通过 + 版本读得出）。
 */

/** 建一个临时目录，返回清理函数。 */
function tempDir(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-restore-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }),
  };
}

/** 造一个已迁移到最新版本的库，并写入一行 media。 */
function makeDb(file: string, title: string): void {
  const db = openDatabase(file);
  try {
    migrate(db);
    db.prepare(
      `INSERT INTO media (id, kind, title, status, updatedAt)
       VALUES (?, 'movie', ?, 0, '2026-01-01T00:00:00.000Z')`,
    ).run(`m-${title}`, title);
  } finally {
    db.close();
  }
}

/** 读库里第一条 media 的标题（验证恢复后真的是备份里的内容）。 */
function readTitle(file: string): string {
  const db = openDatabase(file);
  try {
    const row = db.prepare('SELECT title FROM media ORDER BY title LIMIT 1').get() as
      | { title: string }
      | undefined;
    return row?.title ?? '';
  } finally {
    db.close();
  }
}

/** 读出全部标题（需要确认「有没有混进某一行」时用）。 */
function readTitles(file: string): string[] {
  const db = openDatabase(file);
  try {
    return (
      db.prepare('SELECT title FROM media ORDER BY title').all() as Array<{ title: string }>
    ).map((row) => row.title);
  } finally {
    db.close();
  }
}

/**
 * 模拟崩溃：子进程在 WAL 里提交更新与新增后**强制终止**（不 close），
 * 留下 `-wal`（其中含已提交但未 checkpoint 的数据）。
 */
function crashWithPendingWal(dbPath: string): void {
  const script = `
const Database = require('better-sqlite3');
const db = new Database(process.argv[1]);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
const tx = db.transaction(() => {
  db.prepare("UPDATE media SET title = '崩溃后改的标题' WHERE id = 'm-快照标题'").run();
  db.prepare("INSERT INTO media (id, kind, title, status, updatedAt) VALUES ('m-只在WAL','movie','只在 WAL 的片',0,'2026-01-01T00:00:00.000Z')").run();
});
tx();
console.log('committed');
process.kill(process.pid, 'SIGKILL');
`;
  const result = spawnSync(process.execPath, ['-e', script, dbPath], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    // Playwright 会给子进程设 FORCE_COLOR，而测试运行器自己设了 NO_COLOR：
    // 两者同在时 Node 会往 stderr 打一条「NO_COLOR is ignored」警告（与脚本无关）。
    // 这里两个都清掉，让 stderr 只承载真实错误。
    env: { ...process.env, NO_COLOR: undefined, FORCE_COLOR: undefined },
  });
  // Windows 上 SIGKILL 由 TerminateProcess 模拟：exit code 可能为 1、signal 为 null；
  // POSIX 上是 signal=SIGKILL。关键证据是「提交完成」且进程未走正常 close。
  expect(result.stdout.trim(), `子进程应先完成提交：${result.stderr}`).toBe('committed');
  // 兜底：即使环境又注入别的告警，也只认「真正的错误行」（Node 自身告警不算脚本失败）。
  const envNoise = /FORCE_COLOR|NO_COLOR|ExperimentalWarning|--trace-warnings/;
  const realStderr = result.stderr
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !envNoise.test(line))
    .join('\n');
  expect(realStderr, `子进程 stderr 不得有真实错误：${result.stderr}`).toBe('');
  expect(
    result.signal !== null || (result.status !== null && result.status !== 0),
    '子进程必须被强制终止（不能正常 close）',
  ).toBe(true);
}

test.describe('planRestore：只在计划阶段做校验，不动文件', () => {
  test('备份不存在 → 拒绝并给出路径', () => {
    const { dir, cleanup } = tempDir();
    try {
      const plan = planRestore({
        backupPath: path.join(dir, 'nope.bak'),
        targetDbPath: path.join(dir, 'target.sqlite'),
      });
      expect(plan.ok).toBe(false);
      if (!plan.ok) expect(plan.reason).toContain('备份文件不存在');
    } finally {
      cleanup();
    }
  });

  test('备份是空文件 → 拒绝（防止用半个文件覆盖可用库）', () => {
    const { dir, cleanup } = tempDir();
    try {
      const empty = path.join(dir, 'empty.bak');
      fs.writeFileSync(empty, '');
      const plan = planRestore({
        backupPath: empty,
        targetDbPath: path.join(dir, 'target.sqlite'),
      });
      expect(plan.ok).toBe(false);
      if (!plan.ok) expect(plan.reason).toContain('备份文件不可用');
    } finally {
      cleanup();
    }
  });

  test('备份与目标同一路径 → 拒绝（不能就地恢复）', () => {
    const { dir, cleanup } = tempDir();
    try {
      const target = path.join(dir, 'same.sqlite');
      makeDb(target, 'A');
      const plan = planRestore({ backupPath: target, targetDbPath: target });
      expect(plan.ok).toBe(false);
      if (!plan.ok) expect(plan.reason).toContain('相同');
    } finally {
      cleanup();
    }
  });

  test('合法备份 → 计划含版本号；目标存在时给出改名路径，不存在时为 null', () => {
    const { dir, cleanup } = tempDir();
    try {
      const backup = path.join(dir, 'good.bak');
      makeDb(backup, 'A');

      const withTarget = planRestore({
        backupPath: backup,
        targetDbPath: path.join(dir, 'target.sqlite'),
      });
      expect(withTarget.ok).toBe(true);
      if (withTarget.ok) {
        expect(withTarget.backupVersion).toBe(CURRENT_SCHEMA_VERSION);
        // 目标不存在 ⇒ 无需改名
        expect(withTarget.asidePath).toBeNull();
      }

      const existingTarget = path.join(dir, 'existing.sqlite');
      makeDb(existingTarget, 'B');
      const withExisting = planRestore({ backupPath: backup, targetDbPath: existingTarget });
      expect(withExisting.ok).toBe(true);
      if (withExisting.ok) expect(withExisting.asidePath).not.toBeNull();
    } finally {
      cleanup();
    }
  });

  test('planRestore 绝不改动文件（只读校验）', () => {
    const { dir, cleanup } = tempDir();
    try {
      const backup = path.join(dir, 'good.bak');
      const target = path.join(dir, 'target.sqlite');
      makeDb(backup, 'A');
      makeDb(target, 'B');
      const before = {
        backupSize: fs.statSync(backup).size,
        targetSize: fs.statSync(target).size,
        files: fs.readdirSync(dir).sort(),
      };

      planRestore({ backupPath: backup, targetDbPath: target });

      expect(fs.statSync(backup).size).toBe(before.backupSize);
      expect(fs.statSync(target).size).toBe(before.targetSize);
      expect(fs.readdirSync(dir).sort()).toEqual(before.files);
    } finally {
      cleanup();
    }
  });
});

test.describe('applyRestore：原库保留 + 备份不丢 + 结果可验证', () => {
  test('完整恢复：目标内容变成备份内容，原库改名留存，备份文件仍在', () => {
    const { dir, cleanup } = tempDir();
    try {
      const backup = path.join(dir, 'snapshot.bak');
      const target = path.join(dir, 'live.sqlite');
      makeDb(backup, '备份里的片');
      makeDb(target, '被覆盖的片');

      const plan = planRestore({ backupPath: backup, targetDbPath: target });
      expect(plan.ok).toBe(true);
      const outcome = applyRestore(plan);

      // 1) 内容确实换成了备份里的
      expect(readTitle(target)).toBe('备份里的片');
      // 2) 原库被保留（不删除）
      expect(outcome.asidePath).not.toBeNull();
      expect(fs.existsSync(outcome.asidePath!)).toBe(true);
      expect(readTitle(outcome.asidePath!)).toBe('被覆盖的片');
      // 3) 备份文件没被移动/删除
      expect(fs.existsSync(backup)).toBe(true);
      // 4) 版本号读得出
      expect(outcome.version).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      cleanup();
    }
  });

  test('目标库不存在时也能恢复（首次部署场景）', () => {
    const { dir, cleanup } = tempDir();
    try {
      const backup = path.join(dir, 'snapshot.bak');
      const target = path.join(dir, 'fresh.sqlite');
      makeDb(backup, '唯一一片');

      const plan = planRestore({ backupPath: backup, targetDbPath: target });
      const outcome = applyRestore(plan);
      expect(outcome.asidePath, '没有原库可挪').toBeNull();
      expect(readTitle(target)).toBe('唯一一片');
    } finally {
      cleanup();
    }
  });

  test('失败计划被执行时明确拒绝（不静默什么都不做）', () => {
    expect(() => applyRestore({ ok: false, reason: '备份损坏' })).toThrow(/不能执行恢复：备份损坏/);
  });

  test('asidePathFor：带时间戳且不与库文件同名', () => {
    const aside = asidePathFor('C:/data/umm.sqlite', new Date('2026-11-17T04:05:06.789Z'));
    expect(aside).toContain('umm.sqlite.corrupt-');
    expect(aside).not.toBe('C:/data/umm.sqlite');
    // 时间戳里不应有冒号（Windows 文件名非法字符）——只看文件名，不看去重盘符
    expect(path.basename(aside).includes(':')).toBe(false);
    expect(path.basename(aside).match(/\./g)?.length).toBeGreaterThanOrEqual(2);
  });

  test('与真实迁移流程衔接：backupBeforeMigration 产出的文件能被 planRestore 接受', () => {
    const { dir, cleanup } = tempDir();
    try {
      const live = path.join(dir, 'live.sqlite');
      makeDb(live, '迁移前数据');

      // 拿一个真实 backups：把 live 复制成「旧版本库」再让 backupBeforeMigration 备份它
      const db = openDatabase(live);
      let backupFile = '';
      try {
        // 库里是当前版本，模拟「下一次迁移」会产生的备份（current < target 即备份）
        const result = backupBeforeMigration(
          db,
          live,
          CURRENT_SCHEMA_VERSION,
          CURRENT_SCHEMA_VERSION + 1,
        );
        expect(
          result.created,
          `确实产生了备份（skippedReason=${result.skippedReason} error=${result.error ?? ''}）`,
        ).toBe(true);
        expect(result.verified, '备份自检通过').toBe(true);
        backupFile = result.path;
      } finally {
        db.close();
      }

      expect(fs.existsSync(backupFile)).toBe(true);
      // 关键：备份模块产出的文件必须能被恢复模块接受（两个模块的契约对齐）
      const plan = planRestore({ backupPath: backupFile, targetDbPath: live });
      expect(
        plan.ok,
        `planRestore 应接受 backupBeforeMigration 的产物：${plan.ok ? '' : plan.reason}`,
      ).toBe(true);
    } finally {
      cleanup();
    }
  });
});

test.describe('WAL/SHM：恢复必须整组隔离（崩溃遗留 sidecar 回归）', () => {
  test('崩溃遗留 WAL：恢复只得到备份内容，原库整组保留（含 WAL 中已提交数据）', () => {
    const { dir, cleanup } = tempDir();
    try {
      const live = path.join(dir, 'live.sqlite');
      makeDb(live, '快照标题');

      // 真实迁移前备份（VACUUM INTO）：只有快照时刻的内容
      const db = openDatabase(live);
      let backupFile = '';
      try {
        const result = backupBeforeMigration(
          db,
          live,
          CURRENT_SCHEMA_VERSION,
          CURRENT_SCHEMA_VERSION + 1,
        );
        expect(result.created, `需要备份：${result.skippedReason ?? ''}`).toBe(true);
        backupFile = result.path;
      } finally {
        db.close();
      }

      // 崩溃：更新 + 新增只落在 WAL 里，未 checkpoint
      crashWithPendingWal(live);
      expect(fs.existsSync(`${live}-wal`), '崩溃必须留下 WAL').toBe(true);

      const plan = planRestore({ backupPath: backupFile, targetDbPath: live });
      expect(plan.ok, plan.ok ? '' : plan.reason).toBe(true);
      const outcome = applyRestore(plan);

      // 1) 恢复结果严格来自备份：没有崩溃后的任何改动
      expect(readTitles(live), '恢复库不得混入旧 WAL 数据').toEqual(['快照标题']);

      // 2) 原库整组保留：WAL 被带走，重放后崩溃前已提交的数据仍在
      expect(outcome.asidePath).not.toBeNull();
      expect(fs.existsSync(`${outcome.asidePath!}-wal`), 'aside 必须带走原 WAL').toBe(true);
      expect(readTitles(outcome.asidePath!).sort(), 'aside 重放 WAL 后保留已提交数据').toEqual(
        ['崩溃后改的标题', '只在 WAL 的片'].sort(),
      );

      // 3) 原位不得残留旧 sidecar（否则下一次启动会把它们回放到恢复库）
      expect(fs.existsSync(`${live}-wal`)).toBe(false);
    } finally {
      cleanup();
    }
  });

  test('主库缺失但残留 WAL/SHM：计划拒绝，绝不把旧 WAL 回放到恢复库', () => {
    const { dir, cleanup } = tempDir();
    try {
      const backup = path.join(dir, 'good.bak');
      makeDb(backup, '唯一快照');
      const target = path.join(dir, 'target.sqlite');
      fs.writeFileSync(`${target}-wal`, 'orphan-wal');
      fs.writeFileSync(`${target}-shm`, 'orphan-shm');

      const plan = planRestore({ backupPath: backup, targetDbPath: target });
      expect(plan.ok).toBe(false);
      if (!plan.ok) expect(plan.reason).toContain('残留');
      // 拒绝时不改动任何文件
      expect(fs.readFileSync(`${target}-wal`, 'utf8')).toBe('orphan-wal');
      expect(fs.readFileSync(`${target}-shm`, 'utf8')).toBe('orphan-shm');
    } finally {
      cleanup();
    }
  });

  test('保留路径（主库或 sidecar）已被占用：计划拒绝，不覆盖已有文件', () => {
    const { dir, cleanup } = tempDir();
    try {
      const backup = path.join(dir, 'good.bak');
      makeDb(backup, '快照');
      const target = path.join(dir, 'target.sqlite');
      makeDb(target, '原库');
      const at = new Date('2026-11-29T01:02:03.456Z');
      const aside = asidePathFor(target, at);

      for (const occupied of [aside, `${aside}-wal`, `${aside}-shm`]) {
        fs.writeFileSync(occupied, 'occupied');
        const plan = planRestore({ backupPath: backup, targetDbPath: target, at });
        expect(plan.ok, occupied).toBe(false);
        if (!plan.ok) expect(plan.reason).toContain('拒绝覆盖');
        expect(fs.readFileSync(occupied, 'utf8'), '已有文件不得被覆盖').toBe('occupied');
        fs.rmSync(occupied);
      }
    } finally {
      cleanup();
    }
  });
});
