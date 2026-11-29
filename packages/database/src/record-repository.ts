/**
 * IRecordRepository 的 SQLite 实现（ADR-028 D3；端口定义于 @umm/domain）。
 *
 * 存储粒度（2026-10-11 设计裁定）：**平台×媒体类型「一类型一表」**（如
 * `douban_movie`）——表名即 store，行内无 store 列。写入线沿用扩展存量形状
 * （store = `'<provider>_records'`、键 `'{type}::{providerId}'`），本层按键前缀
 * 派生目标表（命名/校验见 `./store-tables`）。
 *
 * 语义对齐 IDB 写路径（app 的 engine/database/record-store）：
 * - 同键写入按「当前行 recordVersion + 1」递增（乐观锁基线一致），
 *   **不信任调用方携带的版本值**；
 * - 键推导：领域 `Identity.fromUrl`（canonical URL → `{type}::{providerId}`）。
 *   与 app 适配器的 `UrlResolverBuilder` 存在覆盖差：app 专属形态（如部分 PT
 *   站点）不在 domain 覆盖内，此类记录由 ingest 管线走**显式键** `upsert()`
 *   写入（键来自备份数据集，天然权威），不经 `save()`。
 */
import type { IRecordRepository } from '@umm/domain/record/i-record-repository';
import type { StoreRecordSnapshot } from '@umm/domain/record/store-record';
import { StoreRecord } from '@umm/domain/record/store-record';
import { Identity } from '@umm/domain/identity/identity';
import { ensureRecordTable } from './migrations';
import { toRow, fromRow, type RecordRow } from './record-rows';
import { providerName, tableForEntry, tablePrefix } from './store-tables';
import type { SqliteDatabase } from './open';

/** 派生目标表（写路径：不可派生即抛错——禁止记录静默落错表/丢失）。 */
function requireTable(storeName: string, key: string): string {
  const table = tableForEntry(storeName, key);
  if (!table) {
    throw new Error(`Cannot derive table for store="${storeName}" key="${key}"`);
  }
  return table;
}

/** 键推导：canonical URL via domain Identity（`{type}::{providerId}`）。 */
function resolveKeyFromUrl(url: string): string {
  const identity = Identity.fromUrl(url);
  if (!identity) {
    throw new Error(`Cannot resolve storage key for URL: ${url}`);
  }
  return identity.storeKey;
}

/**
 * 行内容比对（**不含 recordVersion**）：内容相同 ⇒ sync 保持原版本。
 * 防的是周期快照推送把每行 recordVersion 推成噪声（镜像无 CAS 消费者，
 * 但版本语义是 upsert 的既有承诺，不该被重复推送破坏）。
 */
function rowsEqualExceptVersion(a: RecordRow, b: RecordRow): boolean {
  return (
    a.id === b.id &&
    a.url === b.url &&
    a.status === b.status &&
    a.rating === b.rating &&
    a.comment === b.comment &&
    a.updatedAt === b.updatedAt &&
    a.linkedIds === b.linkedIds &&
    a.primaryPlatform === b.primaryPlatform &&
    a.sources === b.sources &&
    a.schemaVersion === b.schemaVersion
  );
}

export class SqliteRecordRepository implements IRecordRepository {
  private readonly db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.db = db;
  }

  async findByKey(storeName: string, key: string): Promise<StoreRecord | null> {
    const table = tableForEntry(storeName, key);
    if (!table || !this.hasTable(table)) return null;
    const row = this.db.prepare(`SELECT * FROM "${table}" WHERE key = ?`).get(key) as
      | RecordRow
      | undefined;
    return row ? StoreRecord.fromSnapshot(fromRow(row)) : null;
  }

  async save(storeName: string, record: StoreRecord): Promise<void> {
    const key = resolveKeyFromUrl(record.url);
    this.upsert(storeName, key, record.toSnapshot());
  }

  /** 表存在性（sqlite_master；表名为内部白名单产物，白名单外调用方已在前层拒绝）。 */
  hasTable(table: string): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) as unknown;
    return row !== undefined;
  }

  /**
   * 记录表结构判定（PRAGMA table_info）：派生表恒含 `key` + `url` 两列
   * （createRecordTableSql 的形状契约）。v3 起的 media 主体表（`id` 主键、
   * 无 `url`）等非记录表类据此排除——listTables 的契约是「平台×类型」表
   * （/api/stores 导航数据源），不得被新表类污染。
   */
  private isRecordTable(name: string): boolean {
    const columns = this.db.pragma(`table_info("${name}")`) as Array<{ name: string }>;
    const names = new Set(columns.map((column) => column.name));
    return names.has('key') && names.has('url');
  }

  /** 镜像中全部「平台×类型」表及行数（`/api/stores` 导航数据源；非记录表已滤除）。 */
  listTables(): Array<{ store: string; count: number }> {
    const tables = (
      this.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as Array<{ name: string }>
    )
      .map((r) => r.name)
      .filter((name) => this.isRecordTable(name));
    return tables.map((name) => {
      const { n } = this.db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number };
      return { store: name, count: n };
    });
  }

  /**
   * Core primitive: upsert by explicit key（ingest/显式键路径与 save() 共用）。
   * 目标表由 (store, key) 派生；表不存在则幂等建表。
   * Returns the persisted recordVersion.
   */
  upsert(storeName: string, key: string, snapshot: StoreRecordSnapshot): number {
    return this.upsertIntoTable(requireTable(storeName, key), key, snapshot);
  }

  /** 按已知表 upsert（syncTable 等内部分派路径用，避免二次表名派生）。 */
  private upsertIntoTable(table: string, key: string, snapshot: StoreRecordSnapshot): number {
    const run = this.db.transaction(() => {
      ensureRecordTable(this.db, table);
      const current = this.db
        .prepare(`SELECT recordVersion FROM "${table}" WHERE key = ?`)
        .get(key) as { recordVersion: number | null } | undefined;
      const nextVersion = (current?.recordVersion ?? 0) + 1;
      const row = toRow(table, key, { ...snapshot, recordVersion: nextVersion });
      this.db
        .prepare(
          `INSERT INTO "${table}"
             (key, id, url, status, rating, comment, updatedAt, linkedIds,
              primaryPlatform, sources, schemaVersion, recordVersion)
           VALUES
             (@key, @id, @url, @status, @rating, @comment, @updatedAt, @linkedIds,
              @primaryPlatform, @sources, @schemaVersion, @recordVersion)
           ON CONFLICT(key) DO UPDATE SET
             id = @id, url = @url, status = @status, rating = @rating, comment = @comment,
             updatedAt = @updatedAt, linkedIds = @linkedIds,
             primaryPlatform = @primaryPlatform, sources = @sources,
             schemaVersion = @schemaVersion, recordVersion = @recordVersion`,
        )
        .run(row);
      return nextVersion;
    });
    return run();
  }

  /**
   * Snapshot-sync primitive（形态 A 镜像的删除传播；ADR-028 D1「整包」方向）：
   * payload 视为该 **provider** 的权威全集 —— 单个事务内按键前缀分派到各
   * 「平台×类型」表，逐表「删缺失键 + 合并出现的键」；本轮未出现的类型表整体
   * 清空（删除传播跨类型同样成立）。合并规则与 upsert 一致（版本 = 当前 + 1），
   * 但**内容未变的行保持原版本**（见 rowsEqualExceptVersion）。空 entries =
   * 清空该 provider 的全部类型表。
   */
  syncStore(
    storeName: string,
    entries: Array<{ key: string; record: StoreRecordSnapshot }>,
  ): { accepted: number; removed: number; unchanged: number } {
    const provider = providerName(storeName);
    if (!provider) {
      throw new Error(`Cannot derive provider from store="${storeName}"`);
    }
    const groups = new Map<string, Array<{ key: string; record: StoreRecordSnapshot }>>();
    for (const entry of entries) {
      const table = requireTable(storeName, entry.key);
      const group = groups.get(table) ?? [];
      group.push(entry);
      groups.set(table, group);
    }
    const prefix = tablePrefix(provider);
    const run = this.db.transaction(() => {
      const existing = (
        this.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
          )
          .all() as Array<{ name: string }>
      )
        .map((r) => r.name)
        .filter((name) => name.startsWith(prefix));
      const allTables = new Set([...existing, ...groups.keys()]);
      let accepted = 0;
      let removed = 0;
      let unchanged = 0;
      for (const table of allTables) {
        const result = this.syncTable(table, groups.get(table) ?? []);
        accepted += result.accepted;
        removed += result.removed;
        unchanged += result.unchanged;
      }
      return { accepted, removed, unchanged };
    });
    return run();
  }

  /** 单表快照合并（syncStore 的分表执行体；语义见 syncStore 头注）。 */
  private syncTable(
    table: string,
    entries: Array<{ key: string; record: StoreRecordSnapshot }>,
  ): { accepted: number; removed: number; unchanged: number } {
    const existing = this.hasTable(table)
      ? (this.db.prepare(`SELECT * FROM "${table}"`).all() as RecordRow[])
      : [];
    const existingByKey = new Map(existing.map((row) => [row.key, row]));

    const keep = new Set(entries.map((entry) => entry.key));
    let removed = 0;
    for (const row of existing) {
      if (!keep.has(row.key)) {
        this.db.prepare(`DELETE FROM "${table}" WHERE key = ?`).run(row.key);
        removed += 1;
      }
    }

    let accepted = 0;
    let unchanged = 0;
    for (const { key, record } of entries) {
      const current = existingByKey.get(key);
      if (current) {
        const candidate = toRow(table, key, {
          ...record,
          recordVersion: current.recordVersion ?? 0,
        });
        if (rowsEqualExceptVersion(current, candidate)) {
          unchanged += 1;
          accepted += 1;
          continue;
        }
      }
      this.upsertIntoTable(table, key, record);
      accepted += 1;
    }
    return { accepted, removed, unchanged };
  }
}
