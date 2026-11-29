/**
 * 数据库迁移**前**的自动备份（`VACUUM INTO`）。
 *
 * 为什么需要：v11 及之前的所有迁移都是「就地推进 user_version」。一旦迁移写坏数据
 * 或用户随后退回旧版本（§91 降级保护会让旧版本拒绝启动），唯一能回到可用状态的办法
 * 就是有迁移前快照。此前完全没有——出问题只能靠用户自己有没有拷过文件。
 *
 * 纪律：
 * - **只在真正需要迁移时备份**（版本已是最新则不产生垃圾文件）；
 * - `:memory:` 库不备份（测试/临时库无意义）；
 * - 备份失败**不阻断**迁移，但必须报警（备份属保险，不是前置条件）；
 * - 文件名带迁移前版本 + 时间戳，便于人工挑选恢复；
 * - 备份用 `VACUUM INTO`（单文件、已 checkpoint、保留 user_version）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, type SqliteDatabase } from './open';

const BACKUP_NAME_RE = /^(\d+)-(.+)\.bak$/;

/** 备份文件后缀：`<db>.pre-v<version>-<timestamp>.bak`。 */
export function backupPathFor(dbPath: string, fromVersion: number, at: Date = new Date()): string {
  const stamp = at.toISOString().replace(/[:.]/g, '-').replace('Z', '');
  return `${dbPath}.pre-v${fromVersion}-${stamp}.bak`;
}

export interface BackupResult {
  /** 是否真的写了备份文件。 */
  created: boolean;
  /** 备份文件路径（created=false 时为空）。 */
  path: string;
  /** 未备份的原因（created=false 时给出，供日志）。 */
  skippedReason?: 'memory-db' | 'already-current' | 'failed' | 'unverified';
  /** 失败时的错误消息。 */
  error?: string;
  /** 备份自检是否通过（重开读一次：版本号 + 表可查）。 */
  verified: boolean;
}

/**
 * 备份自检：重开备份文件，确认「能读 + user_version 正确 + 对应 schema 可查」。
 * 只写不验的备份在磁盘满/半写时可能是坏文件——真到要用的时候才发现就晚了。
 */
function verifyBackup(
  backupPath: string,
  expectedVersion: number,
): { ok: boolean; error?: string } {
  let probe: SqliteDatabase | null = null;
  try {
    probe = openDatabase(backupPath);
    const version = probe.pragma('user_version', { simple: true }) as number;
    if (version !== expectedVersion) {
      return { ok: false, error: `backup user_version ${version} != ${expectedVersion}` };
    }
    // v0/v2 不保证有业务表（v2 的派生表按数据按需创建），v1 与 v3+ 各有稳定表。
    if (expectedVersion === 1) {
      probe.prepare('SELECT COUNT(*) AS n FROM records').get();
    } else if (expectedVersion >= 3) {
      probe.prepare('SELECT COUNT(*) AS n FROM media').get();
    } else {
      probe.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    probe?.close();
  }
}

/**
 * 如果 `current` < `target`（即将迁移），把库备份到 `dbPath` 旁。
 * 返回结果供调用方记录；失败不抛（迁移继续）。
 */
export function backupBeforeMigration(
  db: SqliteDatabase,
  dbPath: string,
  current: number,
  target: number,
  at: Date = new Date(),
): BackupResult {
  if (dbPath === ':memory:' || dbPath === '') {
    return { created: false, path: '', skippedReason: 'memory-db', verified: false };
  }
  if (current >= target) {
    return { created: false, path: '', skippedReason: 'already-current', verified: false };
  }
  const targetFile = backupPathFor(dbPath, current, at);
  try {
    // VACUUM INTO 生成一份完整、已 checkpoint 的单文件快照（保留 user_version）。
    db.prepare('VACUUM INTO ?').run(targetFile);
  } catch (err) {
    return {
      created: false,
      path: '',
      skippedReason: 'failed',
      verified: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  const check = verifyBackup(targetFile, current);
  if (!check.ok) {
    // 坏备份比没有备份更危险（会让人以为能恢复）：删掉并标记未验证。
    try {
      fs.rmSync(targetFile, { force: true });
    } catch {
      /* 删不掉也标记失败 */
    }
    return {
      created: false,
      path: '',
      skippedReason: 'unverified',
      verified: false,
      error: check.error,
    };
  }
  return { created: true, path: targetFile, verified: true };
}

/** 删除早于 `keepCount` 的旧备份（按文件名时间戳排序）；返回删除数。 */
export function pruneBackups(dbPath: string, keepCount = 5): number {
  if (keepCount < 1) return 0;
  const dir = path.dirname(dbPath);
  const prefix = `${path.basename(dbPath)}.pre-v`;
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((name) => name.startsWith(prefix) && name.endsWith('.bak'));
  } catch {
    return 0;
  }
  if (names.length <= keepCount) return 0;
  names.sort((left, right) => {
    const a = BACKUP_NAME_RE.exec(left.slice(prefix.length));
    const b = BACKUP_NAME_RE.exec(right.slice(prefix.length));
    // 时间戳决定新旧；版本号仅在同一时刻提供稳定次序（与恢复列表一致）。
    return (
      (a?.[2] ?? '').localeCompare(b?.[2] ?? '') ||
      Number(a?.[1] ?? 0) - Number(b?.[1] ?? 0) ||
      left.localeCompare(right)
    );
  });
  const stale = names.slice(0, names.length - keepCount);
  let removed = 0;
  for (const name of stale) {
    try {
      fs.rmSync(path.join(dir, name));
      removed += 1;
    } catch {
      /* 删不掉就留着（备份宁多勿少） */
    }
  }
  return removed;
}
