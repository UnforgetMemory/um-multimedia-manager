import { test, expect } from '@playwright/test';
import type { MediaSnapshot } from '@umm/contracts/api-media';
import { restoreMediaPayload } from '@umm/web/movies/save-undo';

/**
 * 保存撤销的纯映射：从保存前快照还原 PATCH 字段。
 * 真实风险：空类型数组回写为 [] vs null、可空字段被误省略导致「撤销不彻底」。
 */

function snapshot(overrides: Partial<MediaSnapshot> = {}): MediaSnapshot {
  return {
    id: 'm1',
    kind: 'movie',
    title: '星际穿越',
    originalTitle: 'Interstellar',
    year: 2014,
    summary: '穿越虫洞寻找人类新家园。',
    posterUrl: 'https://example.com/poster.jpg',
    backdropUrl: null,
    genres: ['科幻', '剧情'],
    runtime: 169,
    seasons: [],
    status: 2,
    rating: 10,
    comment: '重看',
    locked: false,
    lockedAt: null,
    primaryPlatform: 'tmdb',
    sources: null,
    schemaVersion: 3,
    recordVersion: 3,
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

test.describe('save-undo（保存撤销映射）', () => {
  test('全字段回写：可空字段保持 null，数组拷贝不共享引用', () => {
    const before = snapshot();
    const payload = restoreMediaPayload(before);
    expect(payload.title).toBe('星际穿越');
    expect(payload.originalTitle).toBe('Interstellar');
    expect(payload.year).toBe(2014);
    expect(payload.runtime).toBe(169);
    expect(payload.genres).toEqual(['科幻', '剧情']);
    expect(payload.genres).not.toBe(before.genres);
    expect(payload.summary).toBe('穿越虫洞寻找人类新家园。');
    expect(payload.posterUrl).toBe('https://example.com/poster.jpg');
    expect(payload.backdropUrl).toBeNull();
    expect(payload.comment).toBe('重看');
    expect(payload.status).toBe(2);
    expect(payload.rating).toBe(10);
    expect(payload.locked).toBe(false);
  });

  test('空类型数组 → null（与编辑表单「无类型」同口径）', () => {
    const payload = restoreMediaPayload(snapshot({ genres: [] }));
    expect(payload.genres).toBeNull();
  });
});
