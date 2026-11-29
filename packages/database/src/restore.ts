/**
 * 从迁移前备份恢复数据库。
 *
 * 为什么需要（X149 取证）：`DatabaseCorruptError` 与 `failStartup` 都告诉用户
 * 「请从迁移前备份（`<库文件名>.pre-v*.bak`）恢复」——但**没有任何命令能做这件事**。
 * 用户只能自己拷文件，还得知道要先停服、要保留原库、要验证拷进去的确实能读。
 * 我们给出了建议却没提供执行建议的手段，这是运维缺口。
 *
 * 纪律（这是「修复数据」的路径，每一步都要保守）：
 * - **绝不删除原库**：改名保留（`<db>.corrupt-<ts>`），留证据供事后分析；
 * - **WAL/SHM 与主库是一组**：崩溃后 `-wal` 里可能有已提交但未 checkpoint 的数据，
 *   只挪主库会让旧 WAL 回放到刚复制的备份上（恢复结果混入崩溃前数据），且保留的
 *   原库不完整。必须整组隔离后才复制备份；
 * - **备份文件只复制不移动**：恢复失败还能重试，原备份不会丢；
 * - **恢复后必须验证**：重开目标库、跑完整性检查、读 user_version；
 * - **先计划后执行**：`planRestore()` 把所有校验做完再动文件，避免半途失败留下残缺状态。
 */
import fs from 'node:fs';
import path from 'node:path';
import { inspectDbFile } from './db-file-guard';
import { assertDatabaseIntegrity, type IntegrityMode } from './integrity';
import { openDatabase } from './open';

/** SQLite 主库旁的两类 sidecar 后缀。 */
const SIDECAR_SUFFIXES = ['-wal', '-shm'] as const;

/** 恢复计划：`ok: false` 时给出可操作原因，不抛错（便于 CLI 友好输出）。 */
export type RestorePlan =
  | { ok: false; reason: string }
  | {
      ok: true;
      backupPath: string;
      targetDbPath: string;
      /** 原库改名后的路径（原库不存在时为 null）。 */
      asidePath: string | null;
      /** 备份里的 schema 版本（便于提示「恢复到 vN」）。 */
      backupVersion: number;
    };

/** 原库改名后缀：`<db>.corrupt-<ISO 时间戳去符号>`。 */
export function asidePathFor(dbPath: string, at: Date = new Date()): string {
  const stamp = at.toISOString().replace(/[:.]/g, '-').replace('Z', '');
  return `${dbPath}.corrupt-${stamp}`;
}

/** 主库 + 其 sidecar 的文件组成员路径。 */
function groupPaths(dbPath: string): string[] {
  return [dbPath, ...SIDECAR_SUFFIXES.map((suffix) => `${dbPath}${suffix}`)];
}

/** 组成员里当前实际存在的路径（主库可能不存在而 sidecar 残留）。 */
function existingGroupMembers(dbPath: string): string[] {
  return groupPaths(dbPath).filter((file) => fs.existsSync(file));
}

/**
 * 校验备份并生成恢复计划（**不改动任何文件**）。
 *
 * @param mode 恢复后对目标库做的完整性检查级别（默认 quick）
 */
export function planRestore(options: {
  backupPath: string;
  targetDbPath: string;
  at?: Date;
  mode?: IntegrityMode;
}): RestorePlan {
  const backupPath = path.resolve(options.backupPath);
  const targetDbPath = path.resolve(options.targetDbPath);

  if (backupPath === targetDbPath) {
    return { ok: false, reason: '备份路径与目标库路径相同（不能就地恢复）' };
  }
  if (!fs.existsSync(backupPath)) {
    return { ok: false, reason: `备份文件不存在：${backupPath}` };
  }
  // 备份本身必须是个能用的 SQLite 库（防止拿一个空文件/半个文件去覆盖可用库）
  const state = inspectDbFile(backupPath);
  if (state.kind !== 'ok') {
    return { ok: false, reason: `备份文件不可用（状态 ${state.kind}）：${backupPath}` };
  }

  let version = 0;
  let probe: ReturnType<typeof openDatabase> | null = null;
  try {
    probe = openDatabase(backupPath);
    version = probe.pragma('user_version', { simple: true }) as number;
    // 备份里也做一次完整性检查：损坏的备份不该被用来覆盖任何东西
    assertDatabaseIntegrity(probe, options.mode ?? 'quick', backupPath);
  } catch (error) {
    return {
      ok: false,
      reason: `备份文件校验失败：${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    probe?.close();
  }

  const targetExists = fs.existsSync(targetDbPath);
  /*
   * 主库缺失但 sidecar 残留：典型的「上一次恢复/移动只挪了主库」，或崩溃留下的孤儿 WAL。
   * 此时若继续恢复，复制过去的备份会被这份旧 WAL 回放污染；sidecar 也可能含已提交数据，
   * 不能默默丢弃。拒绝并要求人工确认，把选择权留给用户。
   */
  const orphanSidecars = existingGroupMembers(targetDbPath).filter((file) => file !== targetDbPath);
  if (!targetExists && orphanSidecars.length > 0) {
    return {
      ok: false,
      reason:
        `目标库主文件不存在，但残留 ${orphanSidecars.map((file) => path.basename(file)).join('、')}；` +
        '为避免把旧 WAL 回放到恢复库，请先人工确认这些文件并移走后重试',
    };
  }

  const asidePath = targetExists ? asidePathFor(targetDbPath, options.at) : null;
  if (asidePath !== null) {
    // 保留路径必须整组可用：覆盖任何一份都等于破坏原始证据。
    const conflicts = existingGroupMembers(asidePath);
    if (conflicts.length > 0) {
      return {
        ok: false,
        reason: `原库保留路径已存在（拒绝覆盖）：${conflicts.join('、')}`,
      };
    }
  }

  return {
    ok: true,
    backupPath,
    targetDbPath,
    asidePath,
    backupVersion: version,
  };
}

export interface RestoreOutcome {
  /** 原库被挪到哪（原库不存在时为 null）。 */
  asidePath: string | null;
  /** 恢复后的 user_version。 */
  version: number;
}

/**
 * 执行恢复：原库整组（主库 + WAL/SHM）改名 → 复制备份到位 → 验证目标库。
 *
 * 任何一步失败都会尽量把原库整组放回去（避免把用户留在「既没库也没备份」的状态）。
 */
export function applyRestore(plan: RestorePlan, mode: IntegrityMode = 'quick'): RestoreOutcome {
  if (!plan.ok) throw new Error(`不能执行恢复：${plan.reason}`);

  const moved: Array<{ from: string; to: string }> = [];
  if (plan.asidePath !== null) {
    /*
     * 顺序：主库先走，sidecar 随后。全程只在同一目录内 rename（同一卷，原子）。
     * 失败时把已移动的成员回滚，原库文件组不残缺。
     */
    for (const suffix of ['', ...SIDECAR_SUFFIXES]) {
      const from = `${plan.targetDbPath}${suffix}`;
      if (!fs.existsSync(from)) continue;
      const to = `${plan.asidePath}${suffix}`;
      if (fs.existsSync(to)) {
        rollbackMoves(moved);
        throw new Error(`原库保留路径已存在（拒绝覆盖）：${to}`);
      }
      const movedOne = renameWithRetry(from, to);
      if (movedOne.error !== undefined) {
        rollbackMoves(moved);
        throw new Error(
          `无法移走原库文件（可能仍有进程占用）：${movedOne.error}。` +
            `请先停止 server 再重试；原库未被删除。`,
        );
      }
      moved.push({ from, to });
    }
  }

  try {
    fs.copyFileSync(plan.backupPath, plan.targetDbPath);
  } catch (error) {
    removeRestoredTarget(plan.targetDbPath);
    rollbackMoves(moved);
    throw new Error(
      `复制备份失败：${error instanceof Error ? error.message : String(error)}` +
        (moved.length > 0 ? `（原库已放回 ${plan.targetDbPath}）` : ''),
    );
  }

  // 恢复后验证：能打开 + 完整性通过 + 版本读得出。
  // 验证失败时把原库整组放回：坏备份不能覆盖用户唯一可用的数据。
  let probe: ReturnType<typeof openDatabase> | null = null;
  try {
    probe = openDatabase(plan.targetDbPath);
    assertDatabaseIntegrity(probe, mode, plan.targetDbPath);
    const version = probe.pragma('user_version', { simple: true }) as number;
    return { asidePath: plan.asidePath, version };
  } catch (error) {
    probe?.close();
    probe = null;
    removeRestoredTarget(plan.targetDbPath);
    rollbackMoves(moved);
    throw new Error(
      `恢复后的数据库不可用，已放回原库：${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    probe?.close();
  }
}

/** rename + Windows 句柄释放重试（与 cleanupDb 同因）。 */
function renameWithRetry(from: string, to: string): { error?: string } {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.renameSync(from, to);
      return {};
    } catch (error) {
      lastError = error;
      const until = Date.now() + 120;
      while (Date.now() < until) {
        /* 短暂等待句柄释放 */
      }
    }
  }
  return { error: lastError instanceof Error ? lastError.message : String(lastError) };
}

/** 回滚已移动的原库成员（反向顺序；回滚失败时文件仍留在 aside，不丢）。 */
function rollbackMoves(moved: ReadonlyArray<{ from: string; to: string }>): void {
  for (const { from, to } of [...moved].reverse()) {
    try {
      fs.renameSync(to, from);
    } catch {
      /* 回滚失败：文件还在 aside，错误消息会给出路径 */
    }
  }
}

/**
 * 删除刚复制到目标位、但未能通过验证的恢复库（含打开后产生的 sidecar）。
 * 只应在原库组已经移走（或本来就不存在）时调用；不会触碰 aside 文件。
 */
function removeRestoredTarget(targetDbPath: string): void {
  for (const suffix of ['', ...SIDECAR_SUFFIXES]) {
    try {
      fs.rmSync(`${targetDbPath}${suffix}`, { force: true });
    } catch {
      /* 删不掉就留着；后续人工处理 */
    }
  }
}
