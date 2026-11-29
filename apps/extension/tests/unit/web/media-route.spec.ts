import { test, expect } from '@playwright/test';
import { buildMediaHash, parseMediaHash } from '@umm/web/movies/media-route';
import { useMediaDeepLink } from '@umm/web/movies/use-media-deep-link';

test.describe('媒体详情深链接路由', () => {
  test('parse/build：media id + 可选 season/episode，非法值返回 null', () => {
    expect(parseMediaHash('#media=abc-123')).toEqual({ mediaId: 'abc-123' });
    expect(parseMediaHash('#media=abc&season=1&episode=2')).toEqual({
      mediaId: 'abc',
      seasonIndex: 1,
      episodeNumber: 2,
    });
    expect(buildMediaHash({ mediaId: 'abc' })).toBe('#media=abc');
    expect(buildMediaHash({ mediaId: 'abc', seasonIndex: 0, episodeNumber: 3 })).toBe(
      '#media=abc&season=0&episode=3',
    );
    expect(parseMediaHash('#season=1')).toBeNull();
    expect(parseMediaHash('#media=')).toBeNull();
    expect(parseMediaHash('')).toBeNull();
    expect(parseMediaHash('#media=abc&season=x')).toEqual({ mediaId: 'abc' });
  });

  test('编码特殊字符可往返；useMediaDeepLink 已导出（供 MoviesView 使用）', () => {
    const id = 'id with 空格/+/#';
    expect(parseMediaHash(buildMediaHash({ mediaId: id }))?.mediaId).toBe(id);
    expect(typeof useMediaDeepLink).toBe('function');
  });
});
