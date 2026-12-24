import { test, expect } from '@playwright/test';
import {
  postMark,
  postMedia,
  putMediaMarks,
  shutdown,
  start,
} from '../../helpers/server-api-fixtures';

/**
 * GET /api/media/backup（ADR-125）：媒体库完整备份。
 *
 * 独立 spec 控尺寸；覆盖空库、marks 定义、media/links/markIds 关联与静态路由优先级。
 */
test.describe('@umm/server media 备份导出（ADR-125）', () => {
  test('空库：formatVersion/exportedAt/空数组；与 /:id 路由不冲突', async () => {
    const { app, base } = await start();
    try {
      const response = await fetch(`${base}/api/media/backup`);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = (await response.json()) as {
        formatVersion: number;
        exportedAt: string;
        marks: unknown[];
        media: unknown[];
      };
      expect(body.formatVersion).toBe(1);
      expect(Date.parse(body.exportedAt)).not.toBeNaN();
      expect(body.marks).toEqual([]);
      expect(body.media).toEqual([]);
    } finally {
      shutdown(app);
    }
  });

  test('完整快照：marks 定义 + media/links/markIds；不混入派生记录表', async () => {
    const { app, base } = await start();
    try {
      const markRes = await postMark(base, { name: '备份标注', color: '#123456' });
      const mark = (await markRes.json()) as { mark: { id: string } };
      const created = await postMedia(base, {
        kind: 'movie',
        title: '备份电影',
        originalTitle: 'Backup Movie',
        year: 2024,
        rating: 9,
        status: 2,
        genres: ['剧情'],
        links: [{ platform: 'tmdb', providerId: '999001', storeKey: 'movie::999001' }],
      });
      const media = (await created.json()) as { media: { id: string; recordVersion: number } };
      expect((await putMediaMarks(base, media.media.id, [mark.mark.id])).status).toBe(200);

      const body = (await (await fetch(`${base}/api/media/backup`)).json()) as {
        formatVersion: number;
        marks: Array<{ id: string; name: string; color?: string; createdAt: string }>;
        media: Array<{
          media: { id: string; title: string; recordVersion: number; kind: string };
          links: Array<{ platform: string; providerId: string }>;
          markIds: string[];
        }>;
      };
      expect(body.formatVersion).toBe(1);
      expect(body.marks).toHaveLength(1);
      expect(body.marks[0]).toMatchObject({
        id: mark.mark.id,
        name: '备份标注',
        color: '#123456',
      });
      expect(body.marks[0]?.createdAt).toBeTruthy();
      expect(body.media).toHaveLength(1);
      expect(body.media[0]?.media).toMatchObject({
        id: media.media.id,
        title: '备份电影',
        recordVersion: media.media.recordVersion,
        kind: 'movie',
      });
      expect(body.media[0]?.links).toEqual([
        expect.objectContaining({ platform: 'tmdb', providerId: '999001' }),
      ]);
      expect(body.media[0]?.markIds).toEqual([mark.mark.id]);
    } finally {
      shutdown(app);
    }
  });
});
