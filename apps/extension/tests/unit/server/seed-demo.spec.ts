import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `npm run seed:demo` 的文档承诺（AGENTS：幂等；12 部影片 + 4 标注）。
 *
 * 用**临时库**跑两遍：第一遍建 12 部影片 + 4 标注，第二遍必须 created=0（幂等）；
 * 然后直接用 Node 内置 sqlite 读库核对行数（不只信 stdout）。
 * 库路径按脚本注释约定用位置参数覆盖（不是 env）。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
// apps/extension/tests/unit/server → 上 5 层才是仓库根（server→unit→tests→extension→apps→root）
const REPO_ROOT = path.resolve(HERE, '../../../../..');

interface SqliteLike {
  prepare(sql: string): {
    all(): Array<Record<string, unknown>>;
    get(): Record<string, unknown> | undefined;
  };
  close(): void;
}

async function countTable(dbPath: string, table: string): Promise<number> {
  const sqlite = (await import('node:sqlite')) as unknown as {
    DatabaseSync: new (path: string) => SqliteLike;
  };
  const db = new sqlite.DatabaseSync(dbPath);
  try {
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get();
    return Number(row?.count ?? -1);
  } finally {
    db.close();
  }
}

test.describe('seed:demo 演示种子（文档承诺可执行）', () => {
  test('两遍播种：12 部影片 / 4 标注，第二遍幂等零新增', async () => {
    const temp = mkdtempSync(path.join(tmpdir(), 'umm-seed-demo-'));
    const dbPath = path.join(temp, 'demo.sqlite');
    try {
      const seedScript = path.join(REPO_ROOT, 'apps/server/scripts/seed-movie-demo.ts');
      const tsx = path.join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs');
      const run = () =>
        spawnSync(process.execPath, [tsx, seedScript, dbPath], {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          timeout: 120_000,
        });

      const first = run();
      const firstOut = `${first.stdout ?? ''}${first.stderr ?? ''}`;
      expect(first.status, `首次播种成功：${firstOut}`).toBe(0);
      expect(firstOut).toContain('marks ready: 4');
      expect(firstOut).toMatch(/movies: created=12 /);

      const second = run();
      const secondOut = `${second.stdout ?? ''}${second.stderr ?? ''}`;
      expect(second.status, `二次播种成功：${secondOut}`).toBe(0);
      expect(secondOut).toMatch(/movies: created=0 skipped=12 /);

      // 直接读库核对（不依赖 stdout）
      expect(await countTable(dbPath, 'media'), '库中 12 部影片').toBe(12);
      expect(await countTable(dbPath, 'marks'), '库中 4 个标注').toBe(4);
      expect((await countTable(dbPath, 'mark_links')) > 0, '种子把标注关联到影片').toBe(true);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
