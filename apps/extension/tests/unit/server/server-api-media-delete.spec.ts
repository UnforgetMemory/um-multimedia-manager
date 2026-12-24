import { test, expect } from '@playwright/test';
import {
  deleteMedia,
  postMark,
  postMedia,
  putMediaMarks,
  shutdown,
  start,
} from '../../helpers/server-api-fixtures';

/**
 * DELETE /api/media/{id}（ADR-123）：CAS 409/400、204 级联 link 与 mark 关联。
 *
 * 从 server-api-media.spec 拆出（新增用例后触达 600 行尺寸门禁）。
 */
test.describe('@umm/server media 删除（ADR-123）', () => {
  test('CAS 409/400、204 级联 link 与 mark 关联、重复删除 404', async () => {
    const { app, base } = await start();
    try {
      const created = await postMedia(base, {
        kind: 'movie',
        title: '待删除条目',
        links: [{ platform: 'douban', providerId: '1292052' }],
      });
      expect(created.status).toBe(201);
      const id = ((await created.json()) as { media: { id: string } }).media.id;

      const markRes = await postMark(base, { name: '删除测试标注' });
      const mark = (await markRes.json()) as { mark: { id: string } };
      expect((await putMediaMarks(base, id, [mark.mark.id])).status).toBe(200);
      const marksBefore = (await (await fetch(`${base}/api/marks`)).json()) as {
        marks: Array<{ id: string; usageCount: number }>;
      };
      expect(marksBefore.marks.find((item) => item.id === mark.mark.id)?.usageCount).toBe(1);

      // 版本不匹配 → 409 + current；缺 expectedVersion → 400
      const conflict = await deleteMedia(base, id, 0);
      expect(conflict.status).toBe(409);
      const conflictBody = (await conflict.json()) as {
        error: string;
        current: { media: { id: string; recordVersion: number } };
      };
      expect(conflictBody.current.media).toMatchObject({ id, recordVersion: 1 });
      expect((await fetch(`${base}/api/media/${id}`, { method: 'DELETE' })).status).toBe(400);

      // 正确版本 → 204；详情 404；mark 关联级联，usageCount 归零
      expect((await deleteMedia(base, id, 1)).status).toBe(204);
      expect((await fetch(`${base}/api/media/${id}`)).status).toBe(404);
      const marksAfter = (await (await fetch(`${base}/api/marks`)).json()) as {
        marks: Array<{ id: string; usageCount: number }>;
      };
      expect(marksAfter.marks.find((item) => item.id === mark.mark.id)?.usageCount).toBe(0);

      // provider link 也释放：同一平台标识可以重新挂到新主体
      const reuse = await postMedia(base, {
        kind: 'movie',
        title: '复用平台标识',
        links: [{ platform: 'douban', providerId: '1292052' }],
      });
      expect(reuse.status).toBe(201);

      // 再次删除同一 id → 404
      expect((await deleteMedia(base, id, 1)).status).toBe(404);
    } finally {
      shutdown(app);
    }
  });
});
