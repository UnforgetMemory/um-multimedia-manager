import { test, expect } from '@playwright/test';
import {
  postMark,
  postMedia,
  putMediaMarks,
  shutdown,
  start,
} from '../../helpers/server-api-fixtures';

/**
 * GET /api/warehouse/audit（ADR-129）：只读完整性审计。
 * 正常库零问题；缺 title/缺 link 的主体被点名；不修复、不写事件。
 */
test.describe('@umm/server 数据完整性审计（ADR-129）', () => {
  async function audit(base: string): Promise<{
    audit: {
      schemaVersion: number;
      integrity: string;
      foreignKeys: { checked: boolean; violations: number };
      media: {
        total: number;
        missingTitle: number;
        missingLinks: number;
        orphanLinks: number;
        outOfRangeYear: number;
        outOfRangeRuntime: number;
      };
      marks: { total: number; orphanLinks: number };
      records: { tables: number; rows: number; invalidStatus: number; invalidRating: number };
      events: { total: number; oldestAt: string | null };
    };
  }> {
    return (await (await fetch(`${base}/api/warehouse/audit`)).json()) as never;
  }

  test('空库：schema 16 / quick_check ok / 零问题', async () => {
    const { app, base } = await start();
    try {
      const { audit: body } = await audit(base);
      expect(body.schemaVersion).toBe(16);
      expect(body.integrity).toBe('ok');
      expect(body.foreignKeys).toEqual({ checked: false, violations: 0 });
      expect(body.media).toEqual({
        total: 0,
        missingTitle: 0,
        missingLinks: 0,
        orphanLinks: 0,
        outOfRangeYear: 0,
        outOfRangeRuntime: 0,
      });
      expect(body.marks).toEqual({ total: 0, orphanLinks: 0 });
      expect(body.records.rows).toBe(0);
      expect(body.records.invalidStatus).toBe(0);
      expect(body.records.invalidRating).toBe(0);
      expect(body.events.total).toBe(0);
      expect(body.events.oldestAt).toBeNull();

      const deep = (await (await fetch(`${base}/api/warehouse/audit?deep=1`)).json()) as {
        audit: {
          integrity: string;
          schemaVersion: number;
          foreignKeys: { checked: boolean; violations: number };
        };
      };
      expect(deep.audit.integrity).toBe('ok');
      expect(deep.audit.foreignKeys).toEqual({ checked: true, violations: 0 });
      expect(deep.audit.schemaVersion).toBe(16);
      expect((await fetch(`${base}/api/warehouse/audit?deep=2`)).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('缺 title / 缺 link 被点名；marks 无孤儿；统计事件', async () => {
    const { app, base } = await start();
    try {
      const titled = await postMedia(base, {
        kind: 'movie',
        title: '有标题有链接',
        links: [{ platform: 'tmdb', providerId: '1' }],
      });
      app.db
        .prepare('INSERT INTO media (id, kind, updatedAt) VALUES (?, ?, ?)')
        .run('audit-no-title', 'movie', '2026-12-12T00:00:00.000Z');
      const id = ((await titled.json()) as { media: { id: string } }).media.id;
      const mark = (await (await postMark(base, { name: '审计' })).json()) as {
        mark: { id: string };
      };
      expect((await putMediaMarks(base, id, [mark.mark.id])).status).toBe(200);

      const { audit: body } = await audit(base);
      expect(body.media.total).toBe(2);
      expect(body.media.missingTitle).toBe(1);
      expect(body.media.missingLinks).toBe(1);
      expect(body.marks).toEqual({ total: 1, orphanLinks: 0 });
      expect(body.events.total).toBeGreaterThan(0);
    } finally {
      shutdown(app);
    }
  });

  test('清理孤儿 mark/provider links：需 confirm、只删孤儿、有效关联保留', async () => {
    const { app, base } = await start();
    try {
      const media = (await (
        await postMedia(base, {
          kind: 'movie',
          title: '清理测试',
          links: [{ platform: 'tmdb', providerId: 'cleanup-1' }],
        })
      ).json()) as { media: { id: string } };
      const mark = (await (await postMark(base, { name: '清理标注' })).json()) as {
        mark: { id: string };
      };
      expect((await putMediaMarks(base, media.media.id, [mark.mark.id])).status).toBe(200);
      app.db
        .prepare('INSERT INTO mark_links (markId, mediaId, createdAt) VALUES (?, ?, ?)')
        .run('ghost-mark', media.media.id, '2026-12-12T00:00:00.000Z');
      app.db
        .prepare(
          'INSERT INTO media_provider_link (mediaId, platform, providerId, updatedAt) VALUES (?, ?, ?, ?)',
        )
        .run('ghost-media', 'tmdb', 'ghost-provider', '2026-12-12T00:00:00.000Z');

      const before = await audit(base);
      expect(before.audit.marks.orphanLinks).toBe(1);
      expect(before.audit.media.orphanLinks).toBe(1);

      expect(
        (
          await fetch(`${base}/api/warehouse/audit/cleanup`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
          })
        ).status,
      ).toBe(400);

      const cleaned = await fetch(`${base}/api/warehouse/audit/cleanup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      expect(cleaned.status).toBe(200);
      expect(await cleaned.json()).toEqual({ deletedMarkLinks: 1, deletedProviderLinks: 1 });

      const after = await audit(base);
      expect(after.audit.marks.orphanLinks).toBe(0);
      expect(after.audit.media.orphanLinks).toBe(0);
      expect(after.audit.marks.total).toBe(1);
      const validLinks = app.db
        .prepare('SELECT COUNT(*) AS n FROM mark_links WHERE markId = ? AND mediaId = ?')
        .get(mark.mark.id, media.media.id) as { n: number };
      expect(validLinks.n).toBe(1);
      const validProviderLinks = app.db
        .prepare('SELECT COUNT(*) AS n FROM media_provider_link WHERE mediaId = ?')
        .get(media.media.id) as { n: number };
      expect(validProviderLinks.n).toBe(1);
    } finally {
      shutdown(app);
    }
  });
});
