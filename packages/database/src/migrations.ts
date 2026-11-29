/**
 * 版本化迁移（SQLite `user_version` 轴）。
 *
 * 纪律（plan §9.2 / §13.1）：
 * - 迁移脚本集中登记；逐级应用、**事务内执行**（失败整体回滚，user_version 不推进）；
 * - fresh 初始化与逐级升级走同一条路径；
 * - 禁止静默删库/重建——破坏性操作必须写成显式迁移步骤并附备份行为说明；
 * - 登记表**只可追加**历史项，不可改写（已发布版本的迁移语义是既成事实）。
 */
import type { SqliteDatabase } from './open';
import { tableForEntry } from './store-tables';

export interface Migration {
  /** 目标版本（从 version-1 升到 version）。 */
  readonly version: number;
  /** 显式 SQL 迁移体（在事务中执行）。 */
  readonly up: (db: SqliteDatabase) => void;
}

/**
 * 单张「平台×类型」表的 DDL（v2 起）。表名即 store（无 store 列）；
 * `rating` 声明 INTEGER（评分语义 = 整数 0–10，2026-10-11 设计裁定）。
 * 表名由 store-tables 白名单校验后带引号拼接（SQLite 表名不可参数化）。
 */
export function createRecordTableSql(table: string): string {
  return `
    CREATE TABLE IF NOT EXISTS "${table}" (
      key              TEXT PRIMARY KEY,
      id               TEXT,
      url              TEXT NOT NULL,
      status           INTEGER NOT NULL DEFAULT 0,
      rating           INTEGER NOT NULL DEFAULT 0,
      comment          TEXT,
      updatedAt        TEXT NOT NULL,
      linkedIds        TEXT NOT NULL DEFAULT '{}',
      primaryPlatform  TEXT,
      sources          TEXT,
      schemaVersion    INTEGER,
      recordVersion    INTEGER
    );
    CREATE INDEX IF NOT EXISTS "idx_${table}_status" ON "${table}" (status);
    CREATE UNIQUE INDEX IF NOT EXISTS "idx_${table}_id" ON "${table}" (id);
  `;
}

/** 幂等建表（仓库 upsert 新表与迁移共用）。 */
export function ensureRecordTable(db: SqliteDatabase, table: string): void {
  db.exec(createRecordTableSql(table));
}

/** 迁移登记表（顺序即执行顺序；见头注「只可追加」纪律）。 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(`
        CREATE TABLE records (
          store            TEXT NOT NULL,
          key              TEXT NOT NULL,
          id               TEXT,
          url              TEXT NOT NULL,
          status           INTEGER NOT NULL DEFAULT 0,
          rating           REAL NOT NULL DEFAULT 0,
          comment          TEXT,
          updatedAt        TEXT NOT NULL,
          linkedIds        TEXT NOT NULL DEFAULT '{}',
          primaryPlatform  TEXT,
          sources          TEXT,
          schemaVersion    INTEGER,
          recordVersion    INTEGER,
          PRIMARY KEY (store, key)
        );
        CREATE INDEX idx_records_status ON records (status);
        CREATE UNIQUE INDEX idx_records_id ON records (id);
      `);
    },
  },
  {
    version: 2,
    up: (db) => {
      // v1 单表（store 列）→ 平台×类型「一类型一表」（2026-10-11 设计裁定）。
      // 保数据迁移：按 (provider, key 的 type 前缀) 分组重建；rating 一并整数化
      // （评分语义 = 整数 0–10）。**不可派生的行直接抛错**——禁止静默丢数据。
      const rows = db.prepare('SELECT * FROM records').all() as Array<{
        store: string;
        key: string;
        id: string | null;
        url: string;
        status: number;
        rating: number;
        comment: string | null;
        updatedAt: string;
        linkedIds: string;
        primaryPlatform: string | null;
        sources: string | null;
        schemaVersion: number | null;
        recordVersion: number | null;
      }>;
      const byTable = new Map<string, typeof rows>();
      for (const row of rows) {
        const table = tableForEntry(row.store, row.key);
        if (!table) {
          throw new Error(
            `v2 migration: cannot derive table for store="${row.store}" key="${row.key}" — refusing to drop data silently`,
          );
        }
        const group = byTable.get(table) ?? [];
        group.push(row);
        byTable.set(table, group);
      }
      for (const [table, group] of byTable) {
        ensureRecordTable(db, table);
        const insert = db.prepare(
          `INSERT INTO "${table}"
             (key, id, url, status, rating, comment, updatedAt, linkedIds,
              primaryPlatform, sources, schemaVersion, recordVersion)
           VALUES
             (@key, @id, @url, @status, @rating, @comment, @updatedAt, @linkedIds,
              @primaryPlatform, @sources, @schemaVersion, @recordVersion)`,
        );
        for (const row of group) {
          insert.run({
            key: row.key,
            id: row.id,
            url: row.url,
            status: row.status,
            rating: Math.round(row.rating),
            comment: row.comment,
            updatedAt: row.updatedAt,
            linkedIds: row.linkedIds,
            primaryPlatform: row.primaryPlatform,
            sources: row.sources,
            schemaVersion: row.schemaVersion,
            recordVersion: row.recordVersion,
          });
        }
      }
      db.exec('DROP TABLE records;');
    },
  },
  {
    version: 3,
    up: (db) => {
      // v3：内容主体（media）与 provider 标识关联（media_provider_link）
      // （ADR-031 D1/D2，2026-10-16）。**追加两张新表，不动**既有
      // `<provider>_<type>` 派生表——派生表持平台侧原始镜像，media 持跨平台
      // 聚合后的主体视图，二者经 link 的 (store, storeKey) 溯源列单向关联
      // （首波不做双向同步，容忍双事实源并存窗口）。存量派生表行**不搬迁**
      // （同 ADR-025「存量不搬迁、读侧永久兼容」裁定），回填由显式工具触发
      // （ADR-031 W-H），与建表解耦。recordVersion 在本表启用真 CAS 乐观锁
      // （D4；区别于派生表维持的 last-write-wins，见 ./media-repository）；
      // locked/lockedAt 为行级冻结锁（D7：采集 ingest 跳过整行字段值，
      // 链接仍可追加）—— ingested 侧跳过逻辑属 W-D，本迁移只落列。
      db.exec(`
        CREATE TABLE IF NOT EXISTS media (
          id              TEXT PRIMARY KEY,
          kind            TEXT NOT NULL,
          title           TEXT,
          originalTitle   TEXT,
          year            INTEGER,
          summary         TEXT,
          posterUrl       TEXT,
          backdropUrl     TEXT,
          genres          TEXT NOT NULL DEFAULT '[]',
          runtime         INTEGER,
          sources         TEXT,
          origin          TEXT,
          primaryPlatform TEXT,
          status          INTEGER NOT NULL DEFAULT 0,
          rating          INTEGER NOT NULL DEFAULT 0,
          comment         TEXT,
          locked          INTEGER NOT NULL DEFAULT 0,
          lockedAt        TEXT,
          schemaVersion   INTEGER,
          recordVersion   INTEGER,
          updatedAt       TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS media_provider_link (
          mediaId    TEXT NOT NULL,
          platform   TEXT NOT NULL,
          providerId TEXT NOT NULL,
          store      TEXT,
          storeKey   TEXT,
          updatedAt  TEXT NOT NULL,
          PRIMARY KEY (mediaId, platform)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mpl_provider
          ON media_provider_link (platform, providerId);
      `);
    },
  },
  {
    version: 4,
    up: (db) => {
      // v4：marks 自由标注层（ADR-032 D1/D5，2026-10-16）。marks 持定义
      // （id/name/color/createdAt，形态 = domain MarkDef 快照）；mark_links
      // 持「主体 ↔ 标注」多对多（关联键 = mediaId——「诺兰导演」是关于片子，
      // 不是关于平台行；同 ADR-031 的 (store, storeKey) 溯源列，此处不复用——
      // marks 无平台语义）。markId 反查索引支撑「按标注查影片」。
      // 存量无 marks 数据（新面）；扩展侧 IDB/备份/ingest 留 M 轨（D4）。
      db.exec(`
        CREATE TABLE IF NOT EXISTS marks (
          id        TEXT PRIMARY KEY,
          name      TEXT NOT NULL,
          color     TEXT,
          createdAt TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS mark_links (
          mediaId   TEXT NOT NULL,
          markId    TEXT NOT NULL,
          createdAt TEXT NOT NULL,
          PRIMARY KEY (mediaId, markId)
        );
        CREATE INDEX IF NOT EXISTS idx_mark_links_mark ON mark_links (markId);
      `);
    },
  },
  {
    version: 5,
    up: (db) => {
      // v5：剧集季/集/特别篇（domain MediaSeason[]）；JSON TEXT 列，读侧容错。
      // 单独列而非塞入 genres/扩展字段：季结构是一等媒体元数据，需可被手工编辑。
      db.exec(`ALTER TABLE media ADD COLUMN seasons TEXT;`);
    },
  },
  {
    version: 6,
    up: (db) => {
      // v6：seasons 触发器级完整性：必须是 JSON 数组（业务不变量仍由 contracts 把关）。
      // 读取保持宽容，避免历史脏行阻断整库；写入（含直接 SQL）在此被兜住。
      db.exec(`
        CREATE TRIGGER media_seasons_json_insert
        BEFORE INSERT ON media
        FOR EACH ROW
        WHEN NEW.seasons IS NOT NULL
          AND CASE
            WHEN json_valid(NEW.seasons) = 0 THEN 1
            ELSE json_type(NEW.seasons) <> 'array'
          END
        BEGIN
          SELECT RAISE(ABORT, 'media.seasons must be a JSON array');
        END;
        CREATE TRIGGER media_seasons_json_update
        BEFORE UPDATE OF seasons ON media
        FOR EACH ROW
        WHEN NEW.seasons IS NOT NULL
          AND CASE
            WHEN json_valid(NEW.seasons) = 0 THEN 1
            ELSE json_type(NEW.seasons) <> 'array'
          END
        BEGIN
          SELECT RAISE(ABORT, 'media.seasons must be a JSON array');
        END;
      `);
    },
  },
  {
    version: 7,
    up: (db) => {
      // v7：PATCH 幂等键登记（operationId 唯一）；与 media 写入同事务记录，
      // 客户端重放同一操作时不重复推进版本。
      db.exec(`
        CREATE TABLE IF NOT EXISTS media_operation (
          operation_id   TEXT PRIMARY KEY,
          media_id       TEXT NOT NULL,
          record_version INTEGER NOT NULL,
          created_at     TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 8,
    up: (db) => {
      // v8：幂等登记按时间清理的索引（保留窗口见 media-repository）。
      db.exec(
        'CREATE INDEX IF NOT EXISTS idx_media_operation_created_at ON media_operation(created_at);',
      );
    },
  },
  {
    version: 9,
    up: (db) => {
      // v9：标注创建幂等键登记。
      db.exec(`
        CREATE TABLE IF NOT EXISTS mark_operation (
          operation_id TEXT PRIMARY KEY,
          mark_id      TEXT NOT NULL,
          created_at   TEXT NOT NULL
        );
      `);
    },
  },
  {
    version: 10,
    up: (db) => {
      // v10：标注幂等登记按时间清理的索引。
      db.exec(
        'CREATE INDEX IF NOT EXISTS idx_mark_operation_created_at ON mark_operation(created_at);',
      );
    },
  },
  {
    version: 11,
    up: (db) => {
      // v11：seasons 业务不变量触发器（JSON 合法性由 v6 负责）：
      // 季号唯一、episodeCount >= 明细数、季内集号唯一、总集数 <= 20000。
      // 读取仍宽容；写入（含直接 SQL）在此被兜住。
      const BODY = `
        NEW.seasons IS NOT NULL
          AND json_valid(NEW.seasons) = 1
          AND json_type(NEW.seasons) = 'array'
          AND (
            (SELECT COUNT(*) FROM json_each(NEW.seasons))
              <> (SELECT COUNT(DISTINCT json_extract(value, '$.number')) FROM json_each(NEW.seasons))
            OR (SELECT COALESCE(SUM(CAST(json_extract(value, '$.episodeCount') AS INTEGER)), 0)
                FROM json_each(NEW.seasons)) > 20000
            OR EXISTS (
              SELECT 1 FROM json_each(NEW.seasons) AS season
              WHERE json_array_length(COALESCE(json_extract(season.value, '$.episodes'), '[]'))
                    > CAST(json_extract(season.value, '$.episodeCount') AS INTEGER)
                 OR (
                   SELECT COUNT(*) - COUNT(DISTINCT json_extract(episode.value, '$.number'))
                   FROM json_each(COALESCE(json_extract(season.value, '$.episodes'), '[]')) AS episode
                 ) > 0
            )
          )
      `;
      db.exec(`
        CREATE TRIGGER media_seasons_business_insert
        BEFORE INSERT ON media
        FOR EACH ROW
        WHEN ${BODY}
        BEGIN
          SELECT RAISE(ABORT, 'media.seasons violates invariants');
        END;
        CREATE TRIGGER media_seasons_business_update
        BEFORE UPDATE OF seasons ON media
        FOR EACH ROW
        WHEN ${BODY}
        BEGIN
          SELECT RAISE(ABORT, 'media.seasons violates invariants');
        END;
      `);
    },
  },
];

/** 当前目标 schema 版本（= 登记表最后一项）。 */
export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

/**
 * 库版本高于当前代码：通常是「回退了应用版本」或误开了新版本创建的库。
 * 继续运行会让旧代码读写未知结构（列缺失/语义变化）→ 数据损坏，必须 fail-closed。
 */
export class SchemaDowngradeError extends Error {
  readonly databaseVersion: number;
  readonly codeVersion: number;

  constructor(databaseVersion: number, codeVersion: number) {
    super(
      `database schema v${databaseVersion} is newer than this build (v${codeVersion}); ` +
        'upgrade the app or point UMM_SERVER_DB at a compatible database',
    );
    this.name = 'SchemaDowngradeError';
    this.databaseVersion = databaseVersion;
    this.codeVersion = codeVersion;
  }
}

/**
 * 逐级应用迁移；返回应用后的 user_version。
 *
 * 降级保护：库版本 > 代码版本时抛 `SchemaDowngradeError`（fail-closed）。
 * 曾静默返回高版本号，随后旧代码对着未知 schema 继续读写——数据损坏风险。
 */
export function migrate(db: SqliteDatabase): number {
  let current = db.pragma('user_version', { simple: true }) as number;
  if (current > CURRENT_SCHEMA_VERSION) {
    throw new SchemaDowngradeError(current, CURRENT_SCHEMA_VERSION);
  }
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    db.transaction(() => {
      migration.up(db);
      db.pragma(`user_version = ${migration.version}`);
    })();
    current = migration.version;
  }
  return current;
}
