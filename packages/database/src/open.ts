/**
 * SQLite 连接工厂（@umm/database，ADR-028 D3 = better-sqlite3 13.x）。
 *
 * 纪律：
 * - 显式 pragma（WAL + busy_timeout）；无隐式全局单例——连接由调用方
 *   （apps/server）持有与关闭。
 * - 本包为 **server 专属**：不引入任何浏览器 API（依赖方向见
 *   docs/architecture/dependency-rules.md；Phase 5 补机器守卫）。
 */
import Database from 'better-sqlite3';
import { assertUsableDbFile } from './db-file-guard';

export type SqliteDatabase = Database.Database;

/**
 * Open (or create) a SQLite database at `file`（':memory:' for tests）with production pragmas.
 *
 * 打开前做文件体检（见 db-file-guard.ts）：SQLite 会把 **0 字节文件**当空库静默初始化，
 * 那会把「数据丢失」伪装成「新库」。非空垃圾文件由 SQLite 自己抛错，无需额外处理。
 */
export function openDatabase(file: string): SqliteDatabase {
  assertUsableDbFile(file);
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 2500');
  return db;
}
