/**
 * 数据完整性审计（ADR-129）：只读、固定数量查询，不修复数据。
 *
 * 覆盖：SQLite quick_check / schema 版本、media 标题/关联/元数据值域、
 * mark_links 孤儿、派生记录表 status/rating 越界、flow_event 规模与最旧时间。
 * 动态表名先经 `isTableName` 白名单；所有统计用简单 COUNT/SUM，不扫文本。
 */
import type { SqliteDatabase } from '@umm/database/open';
import { isTableName } from '@umm/database/store-tables';
import type { WarehouseAudit } from '@umm/contracts/api-warehouse';

function count(db: SqliteDatabase, sql: string): number {
  return (db.prepare(sql).get() as { n: number }).n;
}

export function getAudit(
  db: SqliteDatabase,
  tables: readonly string[],
  deep = false,
): WarehouseAudit {
  const schemaVersion = db.pragma('user_version', { simple: true }) as number;
  const integrity = String(db.pragma(deep ? 'integrity_check' : 'quick_check', { simple: true }));
  const foreignKeys = deep
    ? {
        checked: true,
        violations: (db.prepare('PRAGMA foreign_key_check').all() as unknown[]).length,
      }
    : { checked: false, violations: 0 };

  const totalMedia = count(db, 'SELECT COUNT(*) AS n FROM media');
  const missingTitle = count(
    db,
    "SELECT COUNT(*) AS n FROM media WHERE title IS NULL OR trim(title) = ''",
  );
  const missingLinks = count(
    db,
    'SELECT COUNT(*) AS n FROM media m WHERE NOT EXISTS (SELECT 1 FROM media_provider_link l WHERE l.mediaId = m.id)',
  );
  const mediaOrphanLinks = count(
    db,
    'SELECT COUNT(*) AS n FROM media_provider_link l WHERE NOT EXISTS (SELECT 1 FROM media m WHERE m.id = l.mediaId)',
  );
  const outOfRangeYear = count(
    db,
    'SELECT COUNT(*) AS n FROM media WHERE year IS NOT NULL AND (year < 1800 OR year > 2200)',
  );
  const outOfRangeRuntime = count(
    db,
    'SELECT COUNT(*) AS n FROM media WHERE runtime IS NOT NULL AND (runtime < 0 OR runtime > 10000)',
  );

  const totalMarks = count(db, 'SELECT COUNT(*) AS n FROM marks');
  const orphanLinks = count(
    db,
    `SELECT COUNT(*) AS n
       FROM mark_links l
       LEFT JOIN marks m ON m.id = l.markId
       LEFT JOIN media md ON md.id = l.mediaId
      WHERE m.id IS NULL OR md.id IS NULL`,
  );

  let recordRows = 0;
  let invalidStatus = 0;
  let invalidRating = 0;
  let recordTables = 0;
  for (const table of tables) {
    if (!isTableName(table)) continue;
    recordTables += 1;
    const row = db
      .prepare(
        `SELECT COUNT(*) AS n,
                COALESCE(SUM(CASE WHEN status IS NULL OR status NOT BETWEEN 0 AND 3 THEN 1 ELSE 0 END), 0) AS badStatus,
                COALESCE(SUM(CASE WHEN rating IS NULL OR rating NOT BETWEEN 0 AND 10 THEN 1 ELSE 0 END), 0) AS badRating
           FROM "${table}"`,
      )
      .get() as { n: number; badStatus: number; badRating: number };
    recordRows += row.n;
    invalidStatus += row.badStatus;
    invalidRating += row.badRating;
  }

  const events = db.prepare('SELECT COUNT(*) AS n, MIN(at) AS oldestAt FROM flow_event').get() as {
    n: number;
    oldestAt: string | null;
  };

  return {
    schemaVersion,
    integrity,
    foreignKeys,
    media: {
      total: totalMedia,
      missingTitle,
      missingLinks,
      orphanLinks: mediaOrphanLinks,
      outOfRangeYear,
      outOfRangeRuntime,
    },
    marks: { total: totalMarks, orphanLinks },
    records: {
      tables: recordTables,
      rows: recordRows,
      invalidStatus,
      invalidRating,
    },
    events: { total: events.n, oldestAt: events.oldestAt },
  };
}

/**
 * 清理孤儿关联（ADR-135/136）：删除 mark/media 已不存在的 mark_links，
 * 以及 media 已不存在的 media_provider_link；不触碰任何有效关联。
 */
export function cleanupOrphanLinks(db: SqliteDatabase): {
  deletedMarkLinks: number;
  deletedProviderLinks: number;
} {
  return db.transaction(() => {
    const markLinks = db
      .prepare(
        `DELETE FROM mark_links
         WHERE markId NOT IN (SELECT id FROM marks)
            OR mediaId NOT IN (SELECT id FROM media)`,
      )
      .run();
    const providerLinks = db
      .prepare(
        `DELETE FROM media_provider_link
         WHERE mediaId NOT IN (SELECT id FROM media)`,
      )
      .run();
    return {
      deletedMarkLinks: markLinks.changes,
      deletedProviderLinks: providerLinks.changes,
    };
  })();
}
