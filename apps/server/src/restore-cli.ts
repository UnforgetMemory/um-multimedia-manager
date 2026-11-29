/**
 * `npm run db:restore -- <备份文件>`：把迁移前备份恢复到当前库。
 *
 * 存在理由（X149）：`DatabaseCorruptError` 会告诉用户「请从迁移前备份恢复」，
 * 但此前没有任何命令能做到——用户只能手动拷文件，且不知道要先停服、要保留原库、
 * 要验证拷进去的确实可读。这个 CLI 把那句话变成一件可执行的事。
 *
 * 用法：
 *   npm run db:restore -- <备份文件>
 *   npm run db:restore -- <备份文件> --db <目标库>
 *   npm run db:restore -- --list            # 列出可用的迁移前备份
 *
 * 安全纪律见 `packages/database/src/restore.ts`：原库改名保留、备份只复制、恢复后验证。
 */
import fs from 'node:fs';
import path from 'node:path';
import { applyRestore, planRestore } from '@umm/database/restore';
import { DEFAULT_SERVER_CONFIG } from './config';

/** 迁移前备份命名：`<库名>.pre-v<版本>-<ISO 时间戳，冒号换成短横>.bak`。 */
const BACKUP_NAME_RE = /\.pre-v(\d+)-(\d{4}-\d{2}-\d{2}T[\d:.-]+)\.bak$/;

/**
 * 排序键取**文件名里的时间戳**（迁移代码落盘时写入），而不是文件系统 mtime。
 * 理由（2026-11-25 实测）：同一轮迁移连着写多份备份时，mtime 颗粒度/瞬时负载可能撞在
 * 同一毫秒（Windows 首次全量跑即命中）——旧实现撞 mtime 后退回名字**升序**，`pre-v10`
 * 排到 `pre-v11` 之前，与「新的在前」直接矛盾。文件名时间戳是确定性事实，且复制备份
 * （cp 改 mtime）后仍保持语义正确。
 */
function backupSortKey(file: string): { stamp: string; version: number } {
  const match = BACKUP_NAME_RE.exec(path.basename(file));
  return match ? { stamp: match[2] ?? '', version: Number(match[1]) } : { stamp: '', version: 0 };
}

/** 列出某个库旁边的迁移前备份（按时间倒序，最新的在前）。 */
export function listBackupsFor(dbPath: string): string[] {
  const dir = path.dirname(dbPath);
  const base = path.basename(dbPath);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(`${base}.pre-v`) && name.endsWith('.bak'))
    .map((name) => path.join(dir, name))
    .sort((left, right) => {
      const a = backupSortKey(left);
      const b = backupSortKey(right);
      if (a.stamp !== b.stamp) return a.stamp < b.stamp ? 1 : -1;
      if (a.version !== b.version) return b.version - a.version;
      return left.localeCompare(right);
    });
}

interface ParsedArgs {
  backupPath?: string;
  dbPath: string;
  list: boolean;
}

function parseArgs(argv: readonly string[]): ParsedArgs | { error: string } {
  let dbPath = DEFAULT_SERVER_CONFIG.dbPath;
  let list = false;
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === '--list' || arg === '-l') {
      list = true;
    } else if (arg === '--db') {
      const value = argv[index + 1];
      if (value === undefined || value.trim() === '') return { error: '--db 需要一个路径' };
      dbPath = value;
      index += 1;
    } else if (arg.startsWith('-')) {
      return { error: `未知选项：${arg}` };
    } else {
      positional.push(arg);
    }
  }
  if (list) return { dbPath, list: true };
  if (positional.length === 0) return { error: '缺少备份文件路径' };
  if (positional.length > 1) return { error: `多余参数：${positional.slice(1).join(' ')}` };
  return { backupPath: positional[0], dbPath, list: false };
}

const USAGE = [
  '用法：',
  '  npm run db:restore -- <备份文件>        # 恢复到默认库',
  '  npm run db:restore -- <备份文件> --db <目标库>',
  '  npm run db:restore -- --list            # 列出可用的迁移前备份',
  '',
  '注意：恢复前请先停止 server（库被占用时无法移走原库）。',
].join('\n');

export function runRestoreCli(argv: readonly string[]): number {
  const parsed = parseArgs(argv);
  if ('error' in parsed) {
    console.error(`[db:restore] ${parsed.error}`);
    console.error(USAGE);
    return 1;
  }

  if (parsed.list) {
    const backups = listBackupsFor(parsed.dbPath);
    if (backups.length === 0) {
      console.log(`[db:restore] ${parsed.dbPath} 旁边没有迁移前备份（*.pre-v*.bak）。`);
      return 0;
    }
    console.log(`[db:restore] ${parsed.dbPath} 的迁移前备份（新的在前）：`);
    for (const file of backups) {
      const stat = fs.statSync(file);
      console.log(`  ${file}  (${stat.size} 字节, ${stat.mtime.toISOString()})`);
    }
    return 0;
  }

  const plan = planRestore({ backupPath: parsed.backupPath!, targetDbPath: parsed.dbPath });
  if (!plan.ok) {
    console.error(`[db:restore] 不能恢复：${plan.reason}`);
    return 1;
  }

  console.log(`[db:restore] 备份：${plan.backupPath}（schema v${plan.backupVersion}）`);
  console.log(`[db:restore] 目标：${plan.targetDbPath}`);
  if (plan.asidePath !== null) {
    console.log(`[db:restore] 原库将改名保留（不会删除）：${plan.asidePath}`);
  }

  try {
    const outcome = applyRestore(plan);
    console.log(`[db:restore] 完成。当前库 schema v${outcome.version}，完整性检查通过。`);
    if (outcome.asidePath !== null) {
      console.log(`[db:restore] 原库（保留供排查）：${outcome.asidePath}`);
    }
    return 0;
  } catch (error) {
    console.error(`[db:restore] 失败：${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

// 直接执行时运行（被单测引入时不自动跑）
if (process.argv[1] !== undefined && /restore-cli\.(ts|js)$/.test(process.argv[1])) {
  process.exit(runRestoreCli(process.argv.slice(2)));
}
