import { test, expect } from '@playwright/test';
import {
  deleteMark,
  deleteMedia,
  postMark,
  postMedia,
  putMediaMarks,
  shutdown,
  start,
} from '../../helpers/server-api-fixtures';

/**
 * POST /api/media/backup/import（ADR-134）：服务端单事务增量导入。
 * 覆盖：备份导出 → 删主体/标注 → 导入重建（marksCreated）→ 重复导入 link 409 skip。
 */
test.describe('@umm/server 备份原子导入（ADR-134）', () => {
  test('导出→删空→原子导入；重复 link skip；坏 body 400', async () => {
    const { app, base } = await start();
    try {
      const mark = (await (
        await postMark(base, { name: '恢复标注', color: '#123456' })
      ).json()) as {
        mark: { id: string };
      };
      const media = (await (
        await postMedia(base, {
          kind: 'movie',
          title: '待恢复电影',
          year: 2024,
          rating: 9,
          genres: ['剧情'],
          links: [{ platform: 'tmdb', providerId: 'backup-1' }],
        })
      ).json()) as { media: { id: string } };
      expect((await putMediaMarks(base, media.media.id, [mark.mark.id])).status).toBe(200);

      const backup = (await (await fetch(`${base}/api/media/backup`)).json()) as {
        formatVersion: number;
        marks: unknown[];
        media: unknown[];
      };
      expect(backup.formatVersion).toBe(1);
      expect(backup.media).toHaveLength(1);

      // 删主体与标注定义，导入应重建两者
      expect((await deleteMedia(base, media.media.id, 1)).status).toBe(204);
      expect((await deleteMark(base, mark.mark.id)).status).toBe(200);

      const imported = await fetch(`${base}/api/media/backup/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(backup),
      });
      expect(imported.status).toBe(200);
      expect(await imported.json()).toEqual({
        total: 1,
        created: 1,
        skipped: 0,
        marksCreated: 1,
      });

      const list = (await (
        await fetch(`${base}/api/media?q=${encodeURIComponent('待恢复')}`)
      ).json()) as {
        total: number;
        entries: Array<{
          media: { title: string; rating: number };
          marks: Array<{ name: string }>;
        }>;
      };
      expect(list.total).toBe(1);
      expect(list.entries[0]?.media).toMatchObject({ title: '待恢复电影', rating: 9 });
      expect(list.entries[0]?.marks.map((item) => item.name)).toEqual(['恢复标注']);

      // 重复导入：同 link 已占用 → skipped，不新增
      const again = await fetch(`${base}/api/media/backup/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(backup),
      });
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual({
        total: 1,
        created: 0,
        skipped: 1,
        marksCreated: 0,
      });

      const invalid = await fetch(`${base}/api/media/backup/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ formatVersion: 2 }),
      });
      expect(invalid.status).toBe(400);
    } finally {
      shutdown(app);
    }
  });
});
