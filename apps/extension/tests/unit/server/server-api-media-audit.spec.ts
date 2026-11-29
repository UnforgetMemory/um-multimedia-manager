import { test, expect } from '@playwright/test';
import { postMedia, shutdown, start } from '../../helpers/server-api-fixtures';

/** seasons 只读审计：分页扫描历史/旁路写入的非法结构，报告但不修复。 */
test('GET /api/media/seasons-audit：分页扫描，只报告历史非法 seasons 不修复', async () => {
  const { app, base } = await start();
  try {
    const created = await postMedia(base, {
      kind: 'tv',
      title: '合法剧集',
      seasons: [{ number: 1, episodeCount: 2 }],
    });
    expect(created.status).toBe(201);

    const emptyAudit = (await (await fetch(`${base}/api/media/seasons-audit`)).json()) as {
      total: number;
      scanned: number;
      offset: number;
      nextOffset: number | null;
      invalid: Array<{ id: string; issue: string }>;
    };
    expect(emptyAudit).toMatchObject({ total: 1, scanned: 1, offset: 0, nextOffset: null });
    expect(emptyAudit.invalid).toEqual([]);

    // 模拟旧版本/旁路写入：绕过 v11 业务触发器，直接塞重复季号
    // 旧库两个触发器都不存在（v6 JSON 触发 + v11 业务触发），全部模拟掉
    for (const trigger of [
      'media_seasons_json_insert',
      'media_seasons_json_update',
      'media_seasons_business_insert',
      'media_seasons_business_update',
    ]) {
      app.db.exec(`DROP TRIGGER IF EXISTS ${trigger};`);
    }
    const insert = app.db.prepare(
      'INSERT INTO media (id, kind, updatedAt, seasons) VALUES (?, ?, ?, ?)',
    );
    insert.run(
      'legacy-invalid',
      'tv',
      '2026-11-15T00:00:00.000Z',
      JSON.stringify([
        { number: 1, episodeCount: 1 },
        { number: 1, episodeCount: 1 },
      ]),
    );
    insert.run('legacy-broken-json', 'tv', '2026-11-15T00:00:00.000Z', '{not json');

    const page = (await (await fetch(`${base}/api/media/seasons-audit?limit=1`)).json()) as {
      total: number;
      scanned: number;
      offset: number;
      nextOffset: number | null;
      invalid: Array<{ id: string; issue: string }>;
    };
    expect(page.total).toBe(3);
    expect(page.scanned).toBe(1);
    expect(page.offset).toBe(0);
    expect(page.nextOffset).toBe(1);

    // 逐页取完，收集全部非法行
    const issues: Array<{ id: string; issue: string }> = [];
    let offset: number | null = 0;
    let guard = 0;
    while (offset !== null && guard < 10) {
      const body = (await (
        await fetch(`${base}/api/media/seasons-audit?limit=1&offset=${offset}`)
      ).json()) as {
        total: number;
        scanned: number;
        offset: number;
        nextOffset: number | null;
        invalid: Array<{ id: string; issue: string }>;
      };
      issues.push(...body.invalid);
      offset = body.nextOffset;
      guard += 1;
    }
    expect(issues.map((item) => item.id).sort()).toEqual(['legacy-broken-json', 'legacy-invalid']);
    expect(
      issues.find((item) => item.id === 'legacy-invalid')?.issue,
      '结构非法给字段级原因',
    ).toMatch(/season numbers must be unique/);
    expect(issues.find((item) => item.id === 'legacy-broken-json')?.issue).toBe(
      'invalid seasons JSON',
    );

    // 非法行仍留在库里（只报告不修复）
    const remaining = app.db
      .prepare('SELECT COUNT(*) AS c FROM media WHERE id LIKE ?')
      .get('legacy-%') as { c: number };
    expect(remaining.c).toBe(2);

    const badLimit = await fetch(`${base}/api/media/seasons-audit?limit=99999`);
    expect(badLimit.status).toBe(400);
  } finally {
    shutdown(app);
  }
});
