import { test, expect } from '@playwright/test';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import type { SqliteDatabase } from '@umm/database/open';

/**
 * 分页稳定性的**契约层**守卫：`listMedia` 的每种排序都必须以唯一列 `id` 收尾。
 *
 * 为什么需要：updatedAt / title / rating 都可能大量相等（同分钟导入、同名影片、未评分一律 0）。
 * SQL 的 ORDER BY 在同分记录间不保证稳定，配上 LIMIT/OFFSET 就可能跨页**重复或漏掉**记录。
 * 行为级测试抓不稳（SQLite 恰好按 rowid 扫描时不会复现），所以这里直接钉住发出的 SQL。
 *
 * 顺带：COUNT 与 SELECT 必须共用同一 WHERE —— 否则 total 与分页结果会各说各话。
 */
class FakeDb {
  readonly statements: string[] = [];

  prepare(sql: string): { get: () => { n: number }; all: () => unknown[] } {
    this.statements.push(sql);
    return { get: () => ({ n: 0 }), all: () => [] };
  }
}

function repository(): { repo: SqliteMediaRepository; db: FakeDb } {
  const db = new FakeDb();
  return { repo: new SqliteMediaRepository(db as unknown as SqliteDatabase), db };
}

test.describe('media 列表分页稳定性', () => {
  test('三种排序都以唯一 id 收尾（updated / title / rating）', () => {
    for (const sort of ['updated', 'title', 'rating'] as const) {
      const { repo, db } = repository();
      repo.listMedia({ sort, limit: 10, offset: 0 });
      const selectSql = db.statements.find((sql) => sql.includes('ORDER BY')) ?? '';
      expect(selectSql, `${sort} 排序缺少唯一 tiebreaker：${selectSql}`).toMatch(
        /ORDER BY [\s\S]*?\bid ASC\b/,
      );
    }
  });

  test('COUNT 与 SELECT 共用同一过滤条件（total 与分页一致）', () => {
    const { repo, db } = repository();
    repo.listMedia({ kind: 'movie', status: 2, q: '星际', limit: 5, offset: 10 });
    expect(db.statements).toHaveLength(2);
    const [countSql, selectSql] = db.statements;
    const whereOf = (sql: string): string => {
      const start = sql.indexOf(' WHERE ');
      const orderAt = sql.indexOf(' ORDER BY');
      return sql.slice(start, orderAt === -1 ? undefined : orderAt);
    };
    expect(whereOf(countSql ?? '')).toBe(whereOf(selectSql ?? ''));
  });
});
