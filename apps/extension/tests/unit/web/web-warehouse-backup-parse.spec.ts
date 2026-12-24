import { test, expect } from '@playwright/test';
import { parseMediaBackup } from '@umm/web/warehouse/backup-parse';

/**
 * 备份文件解析（ADR-134）：Web 只做轻量守卫，写库由 server 单事务端点完成。
 */

const valid = {
  formatVersion: 1,
  exportedAt: '2026-12-12T00:00:00.000Z',
  marks: [],
  media: [
    {
      media: {
        id: 'm1',
        kind: 'movie',
        title: '甲',
        genres: ['剧情'],
        status: 2,
        rating: 8,
        locked: false,
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      links: [{ platform: 'tmdb', providerId: '1' }],
      markIds: [],
    },
  ],
};

test.describe('备份解析守卫', () => {
  test('非 JSON / 未知版本 / 坏形状拒绝；合法备份通过', () => {
    expect(parseMediaBackup('{')).toEqual({ ok: false, reason: 'not-json' });
    expect(parseMediaBackup(JSON.stringify({ formatVersion: 2 }))).toEqual({
      ok: false,
      reason: 'invalid-format',
    });
    const parsed = parseMediaBackup(JSON.stringify(valid));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.backup.media).toHaveLength(1);
  });

  test('media/link 必需字段缺失拒绝', () => {
    expect(
      parseMediaBackup(
        JSON.stringify({
          formatVersion: 1,
          exportedAt: 'x',
          marks: [],
          media: [{ media: { id: 'm1', kind: 'movie' }, links: [], markIds: [] }],
        }),
      ),
    ).toEqual({ ok: false, reason: 'invalid-format' });
  });
});
