/**
 * 数据库**页级**完整性检查（文件头校验之外的深一层）。
 *
 * 为什么需要（探针实测，X134）：
 * - 文件头合法但页内容损坏的库，`new Database(file)` **能正常打开、不报错**；
 * - 只有 `PRAGMA quick_check` / `integrity_check` 才会发现——
 *   它们抛 `SqliteError: database disk image is malformed`；
 * - 健康库上这两条都是 **1–2ms**（5000 行实测），与「大库耗时可观」的猜测相反（§127 曾据此推迟）。
 *
 * 所以「打开成功」不等于「库健康」。放着不管的后果：服务启动成功，然后把损坏的库
 * 当正常库迁移/写入，问题被扩散到备份里，用户最后看到的是某个接口 500 而不是
 * 一句「你的数据库损坏了，请从备份恢复」。
 *
 * 两个模式：
 * - `quick`（默认）：`PRAGMA quick_check`，跳过索引与 UNIQUE 校验，快；
 * - `full`：`PRAGMA integrity_check`，含索引一致性，稍慢但当前规模仍是毫秒级。
 * - `off`：跳过（超大库或已知磁盘缓慢时的逃生口，需显式选择）。
 */
import type { SqliteDatabase } from './open';

export const INTEGRITY_MODES = ['off', 'quick', 'full'] as const;
export type IntegrityMode = (typeof INTEGRITY_MODES)[number];

export class DatabaseCorruptError extends Error {
  readonly mode: Exclude<IntegrityMode, 'off'>;
  readonly detail: string;

  constructor(mode: Exclude<IntegrityMode, 'off'>, detail: string) {
    super(
      `数据库完整性检查失败（${mode === 'quick' ? 'quick_check' : 'integrity_check'}）：${detail}。` +
        '库文件可能已损坏（磁盘错误/异常断电/覆盖写入）。' +
        '请从迁移前备份（`<库文件名>.pre-v*.bak`）恢复；' +
        '确知数据可从别处重建时，也可删除库文件重新开始。',
    );
    this.name = 'DatabaseCorruptError';
    this.mode = mode;
    this.detail = detail;
  }
}

/** 解析 env 值；非法值抛错（与 config.ts 的「不静默回退」纪律一致）。 */
export function parseIntegrityMode(raw: string | undefined): IntegrityMode {
  if (raw === undefined) return 'quick';
  const value = raw.trim();
  if (value === '') {
    throw new RangeError(
      'Invalid UMM_SERVER_INTEGRITY_CHECK: empty string (leave it unset to use the default)',
    );
  }
  if (!(INTEGRITY_MODES as readonly string[]).includes(value)) {
    throw new RangeError(
      `Invalid UMM_SERVER_INTEGRITY_CHECK: ${raw} (expected one of ${INTEGRITY_MODES.join(', ')})`,
    );
  }
  return value as IntegrityMode;
}

export interface IntegrityResult {
  mode: IntegrityMode;
  /** 跳过检查（mode = off，或 :memory: 库）。 */
  skipped: boolean;
  /** 检查耗时（ms），便于日志与将来发现性能回退。 */
  elapsedMs: number;
}

/**
 * 断言数据库通过完整性检查；失败抛 {@link DatabaseCorruptError}。
 *
 * `:memory:` 库不做检查（没有磁盘页，且是测试路径）。
 */
export function assertDatabaseIntegrity(
  db: SqliteDatabase,
  mode: IntegrityMode = 'quick',
  file = '',
): IntegrityResult {
  const startedAt = Date.now();
  if (mode === 'off' || file === ':memory:' || file.startsWith('file:')) {
    return { mode, skipped: true, elapsedMs: 0 };
  }
  const pragma = mode === 'full' ? 'integrity_check' : 'quick_check';
  let rows: unknown;
  try {
    rows = db.pragma(pragma);
  } catch (error) {
    // 页级损坏通常在这里以 SqliteError 抛出，而不是返回一行非 ok 结果。
    throw new DatabaseCorruptError(mode, error instanceof Error ? error.message : String(error));
  }
  const first = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
  const verdict = first ? String(first[pragma] ?? Object.values(first)[0] ?? '') : '';
  if (verdict !== 'ok') {
    throw new DatabaseCorruptError(mode, verdict === '' ? '空结果' : verdict);
  }
  return { mode, skipped: false, elapsedMs: Date.now() - startedAt };
}
