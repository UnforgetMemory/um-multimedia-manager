/**
 * 数据库文件的「打开前体检」。
 *
 * 问题（探针实测）：SQLite 对**0 字节文件**视为「空数据库」，会直接初始化成功。于是：
 * - 用户误把库截断（磁盘满、复制中断、`> file` 重定向失误），
 * - 或从云端恢复到一个空文件，
 * 应用启动**不报错**，跑起来是一套全新的空库——用户看到「我的收藏全没了」，
 * 而程序毫无提示，还会在这个空库上继续迁移（把 `user_version` 推高）。
 *
 * 非空垃圾文件反而会正常抛 `SqliteError: file is not a database`（探针已验），
 * 所以真正需要防的就是「**存在但 0 字节**」这一个形状。
 *
 * 注意：全新部署时文件**不存在**是正常路径（首次创建），必须放行。
 */
import fs from 'node:fs';

/** SQLite 文件头魔数（前 16 字节）。 */
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'utf8');

export type DbFileState =
  | { kind: 'missing' }
  | { kind: 'memory' }
  | { kind: 'empty' }
  | { kind: 'too-small' }
  | { kind: 'bad-magic' }
  | { kind: 'ok' };

/** 检查数据库文件状态（只读，不创建任何东西）。 */
export function inspectDbFile(file: string): DbFileState {
  if (file === ':memory:' || file === '' || file.startsWith('file:')) return { kind: 'memory' };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return { kind: 'missing' };
  }
  if (!stat.isFile()) return { kind: 'missing' };
  if (stat.size === 0) return { kind: 'empty' };
  // SQLite 头必须 100 字节，且前 16 字节是魔数。
  if (stat.size < 100) return { kind: 'too-small' };
  let head: Buffer;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      head = Buffer.alloc(16);
      fs.readSync(fd, head, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { kind: 'ok' }; // 读不了就交给 SQLite 自己报错
  }
  return head.equals(SQLITE_MAGIC) ? { kind: 'ok' } : { kind: 'bad-magic' };
}

export class EmptyDatabaseFileError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(
      `数据库文件存在但为 0 字节（${path}）。` +
        '这通常是复制中断/磁盘满/误重定向造成的**数据丢失**，' +
        '而不是新库——为避免把它当成空库继续写入，启动已中止。' +
        '请从备份恢复，或删除该文件以显式创建一个新库。',
    );
    this.name = 'EmptyDatabaseFileError';
    this.path = path;
  }
}

export class CorruptDatabaseFileError extends Error {
  readonly path: string;
  readonly state: Exclude<DbFileState['kind'], 'missing' | 'memory' | 'ok'>;

  constructor(path: string, state: CorruptDatabaseFileError['state']) {
    super(
      `数据库文件不是有效的 SQLite 数据库（${path}，症状：${state}）。` +
        '请从备份恢复，或删除该文件以显式创建一个新库。',
    );
    this.name = 'CorruptDatabaseFileError';
    this.path = path;
    this.state = state;
  }
}

/**
 * 打开前的守卫：拒绝「0 字节」与「明显损坏」的文件。
 *
 * @throws EmptyDatabaseFileError 0 字节（最危险：SQLite 会静默当空库）
 * @throws CorruptDatabaseFileError 过小或魔数不符
 */
export function assertUsableDbFile(file: string): void {
  const state = inspectDbFile(file);
  if (state.kind === 'empty') throw new EmptyDatabaseFileError(file);
  if (state.kind === 'too-small' || state.kind === 'bad-magic') {
    throw new CorruptDatabaseFileError(file, state.kind);
  }
}
