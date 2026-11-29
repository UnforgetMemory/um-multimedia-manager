/**
 * marks 仓储（ADR-032 D1/D5；schema v4，见 ./migrations）。
 *
 * 形状纪律同记录线：marks 行 ↔ domain `MarkDef` 快照（`@umm/domain/marks/mark-def`）
 * 显式映射；mark_links 持「主体 ↔ 标注」多对多（关联键 = mediaId——标注是关于
 * 片子，不是关于平台行）。删除 = 显式级联（无外键约束，SQLite 默认不开 FK）——
 * 与 v3 的 link 原语同口径，仓储层显式把关，不静默留孤儿。
 *
 * `idx_mark_links_mark` 反查索引服务「删除标注前取受影响媒体」（撤销恢复需要：
 * 删除后按 id 重放关联）。
 */
import type { MarkDefSnapshot } from '@umm/domain/marks/mark-def';
import type { SqliteDatabase } from './open';

/** mark 定义 + 使用计数（列表/筛选面）。 */
export interface MarkWithUsage {
  mark: MarkDefSnapshot;
  usageCount: number;
}

/** mark 已存在（insert 主键冲突——防御性：id 由调用方生成，正常路径不触发）。 */
export class MarkExistsError extends Error {
  constructor(id: string) {
    super(`mark already exists: ${id}`);
    this.name = 'MarkExistsError';
  }
}

/** 标注幂等登记保留窗口（与 media 同口径，可经 ServerConfig 覆盖）。 */
export const MARK_OPERATION_RETENTION_DAYS = 7;

export class SqliteMarkRepository {
  private readonly db: SqliteDatabase;
  private readonly operationRetentionDays: number;

  constructor(db: SqliteDatabase, options: { operationRetentionDays?: number } = {}) {
    this.db = db;
    this.operationRetentionDays = options.operationRetentionDays ?? MARK_OPERATION_RETENTION_DAYS;
  }

  pruneOperations(cutoffIso: string): number {
    return this.db.prepare('DELETE FROM mark_operation WHERE created_at < ?').run(cutoffIso)
      .changes;
  }

  /**
   * 全部定义（按创建序）+ 各自使用计数。
   * 平局（同毫秒 createdAt）按插入序（rowid）——曾以 `m.id`（UUIDv4 随机）
   * 平局，同毫秒连建两条标注即乱序（marks-ops.spec 曾因此 flaky）。
   */
  listMarksWithUsage(): MarkWithUsage[] {
    const rows = this.db
      .prepare(
        `SELECT m.id AS id, m.name AS name, m.color AS color, m.createdAt AS createdAt,
                COUNT(l.markId) AS usageCount
         FROM marks m
         LEFT JOIN mark_links l ON l.markId = m.id
         GROUP BY m.id
         ORDER BY m.createdAt, m.rowid`,
      )
      .all() as Array<MarkDefSnapshot & { usageCount: number }>;
    return rows.map((row) => ({
      mark: {
        id: row.id,
        name: row.name,
        ...(row.color === null ? {} : { color: row.color }),
        createdAt: row.createdAt,
      },
      usageCount: Number(row.usageCount),
    }));
  }

  findMarkById(id: string): MarkDefSnapshot | null {
    const row = this.db
      .prepare('SELECT id, name, color, createdAt FROM marks WHERE id = ?')
      .get(id) as { id: string; name: string; color: string | null; createdAt: string } | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      ...(row.color === null ? {} : { color: row.color }),
      createdAt: row.createdAt,
    };
  }

  findOperation(operationId: string): { markId: string } | null {
    const row = this.db
      .prepare('SELECT mark_id FROM mark_operation WHERE operation_id = ?')
      .get(operationId) as { mark_id: string } | undefined;
    return row ? { markId: row.mark_id } : null;
  }

  /** 插入定义（主键冲突抛 MarkExistsError——不静默覆盖）；可同事务登记幂等键。 */
  insertMark(snapshot: MarkDefSnapshot, operationId?: string): void {
    const run = this.db.transaction(() => {
      try {
        this.db
          .prepare('INSERT INTO marks (id, name, color, createdAt) VALUES (?, ?, ?, ?)')
          .run(snapshot.id, snapshot.name, snapshot.color ?? null, snapshot.createdAt);
      } catch (err) {
        if (err instanceof Error && /UNIQUE constraint failed/.test(err.message)) {
          throw new MarkExistsError(snapshot.id);
        }
        throw err;
      }
      if (operationId !== undefined) {
        this.db
          .prepare(
            'INSERT INTO mark_operation (operation_id, mark_id, created_at) VALUES (?, ?, ?)',
          )
          .run(operationId, snapshot.id, snapshot.createdAt);
        const cutoff = new Date(
          Date.now() - this.operationRetentionDays * 24 * 60 * 60 * 1000,
        ).toISOString();
        this.pruneOperations(cutoff);
      }
    });
    run();
  }

  /** 整体替换定义的name/color（id/createdAt 由调用方经 domain 保值）；可同事务登记幂等键。 */
  updateMark(snapshot: MarkDefSnapshot, operationId?: string): boolean {
    const run = this.db.transaction(() => {
      const result = this.db
        .prepare('UPDATE marks SET name = ?, color = ? WHERE id = ?')
        .run(snapshot.name, snapshot.color ?? null, snapshot.id);
      if (result.changes > 0 && operationId !== undefined) {
        this.registerOperation(operationId, snapshot.id, new Date().toISOString());
      }
      return result.changes > 0;
    });
    return run();
  }

  /** 登记幂等键（同 operationId 已存在则忽略——重放不应清掉首轮登记）。 */
  registerOperation(operationId: string, markId: string, at: string): void {
    const inserted = this.db
      .prepare(
        'INSERT OR IGNORE INTO mark_operation (operation_id, mark_id, created_at) VALUES (?, ?, ?)',
      )
      .run(operationId, markId, at);
    if (inserted.changes > 0) {
      const cutoff = new Date(
        Date.now() - this.operationRetentionDays * 24 * 60 * 60 * 1000,
      ).toISOString();
      this.pruneOperations(cutoff);
    }
  }

  /** 删除定义并级联删链接（事务）；返回是否确有删除。 */
  /** 某标注当前关联的媒体 id（删除前快照；排序保证稳定，供撤销恢复关联）。 */
  mediaIdsForMark(id: string): string[] {
    return (
      this.db
        .prepare('SELECT mediaId FROM mark_links WHERE markId = ? ORDER BY mediaId')
        .all(id) as Array<{
        mediaId: string;
      }>
    ).map((row) => row.mediaId);
  }

  deleteMark(id: string): boolean {
    const run = this.db.transaction(() => {
      const result = this.db.prepare('DELETE FROM marks WHERE id = ?').run(id);
      if (result.changes === 0) return false;
      this.db.prepare('DELETE FROM mark_links WHERE markId = ?').run(id);
      return true;
    });
    return run();
  }

  /** 某主体的全部标注（按名称序，稳定输出）。 */
  marksFor(mediaId: string): MarkDefSnapshot[] {
    const rows = this.db
      .prepare(
        `SELECT m.id AS id, m.name AS name, m.color AS color, m.createdAt AS createdAt
         FROM marks m
         JOIN mark_links l ON l.markId = m.id
         WHERE l.mediaId = ?
         ORDER BY m.name, m.id`,
      )
      .all(mediaId) as Array<{ id: string; name: string; color: string | null; createdAt: string }>;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      ...(row.color === null ? {} : { color: row.color }),
      createdAt: row.createdAt,
    }));
  }

  /**
   * 批量取多条主体的标注（列表页用）：一次 IN 查询替代逐条 marksFor，
   * 把「每页 200 条 × 1 次」压成 1 次。输出顺序与 marksFor 一致（名称序）。
   */
  marksForMany(mediaIds: readonly string[]): Map<string, MarkDefSnapshot[]> {
    const byMedia = new Map<string, MarkDefSnapshot[]>();
    if (mediaIds.length === 0) return byMedia;
    const placeholders = mediaIds.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT l.mediaId AS mediaId, m.id AS id, m.name AS name, m.color AS color,
                m.createdAt AS createdAt
           FROM marks m
           JOIN mark_links l ON l.markId = m.id
           WHERE l.mediaId IN (${placeholders})
           ORDER BY l.mediaId, m.name, m.id`,
      )
      .all(...mediaIds) as Array<{
      mediaId: string;
      id: string;
      name: string;
      color: string | null;
      createdAt: string;
    }>;
    for (const row of rows) {
      const mark: MarkDefSnapshot = {
        id: row.id,
        name: row.name,
        ...(row.color === null ? {} : { color: row.color }),
        createdAt: row.createdAt,
      };
      const bucket = byMedia.get(row.mediaId);
      if (bucket === undefined) byMedia.set(row.mediaId, [mark]);
      else bucket.push(mark);
    }
    return byMedia;
  }

  /**
   * 整 set 语义打标（事务内 diff）：删缺席键 + 插出现键。幂等——
   * 重复 set 同一集合不产生变化（返回空 diff）。markId 合法性由调用方
   * （application 层）预先校验；此处只做链接维护。
   */
  setMediaMarks(
    mediaId: string,
    markIds: readonly string[],
    at: string,
  ): { added: string[]; removed: string[] } {
    const run = this.db.transaction(() => {
      const current = (
        this.db.prepare('SELECT markId FROM mark_links WHERE mediaId = ?').all(mediaId) as Array<{
          markId: string;
        }>
      ).map((row) => row.markId);
      const currentSet = new Set(current);
      const nextSet = new Set(markIds);
      const removed = current.filter((id) => !nextSet.has(id));
      const added = [...nextSet].filter((id) => !currentSet.has(id));
      for (const markId of removed) {
        this.db
          .prepare('DELETE FROM mark_links WHERE mediaId = ? AND markId = ?')
          .run(mediaId, markId);
      }
      const insert = this.db.prepare(
        'INSERT INTO mark_links (mediaId, markId, createdAt) VALUES (?, ?, ?)',
      );
      for (const markId of added) {
        insert.run(mediaId, markId, at);
      }
      return { added, removed };
    });
    return run();
  }
}
