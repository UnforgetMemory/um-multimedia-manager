import { test, expect } from '@playwright/test';
import { recordSnapshotSchema } from '@umm/contracts/api';

/**
 * 记录线形里的 `url` 必须是 http(s)（ingest 边界）。
 *
 * 记录 url 最终会绑定到 Web 的 `<a href>`；若契约放任 `javascript:`/`data:` 落库，
 * 就是可点击 XSS 的数据来源。与扩展侧 safeHref 的 allowlist 同口径。
 */
test.describe('recordSnapshotSchema.url 安全 scheme', () => {
  const base = {
    status: 2,
    rating: 8,
    updatedAt: '2026-10-30T00:00:00.000Z',
    linkedIds: {},
  };

  test('http/https 通过', () => {
    for (const url of ['https://movie.douban.com/subject/1/', 'http://example.test/x']) {
      const parsed = recordSnapshotSchema.safeParse({ ...base, url });
      expect(parsed.success, url).toBe(true);
    }
  });

  test('可执行/非 http(s) scheme 一律 400 级拒绝', () => {
    for (const url of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'ftp://example.test/x',
      '/relative/path',
      'plain-text',
    ]) {
      const parsed = recordSnapshotSchema.safeParse({ ...base, url });
      expect(parsed.success, url).toBe(false);
    }
  });

  test('首尾空白被归一后仍按 scheme 判定', () => {
    const trimmed = recordSnapshotSchema.safeParse({
      ...base,
      url: '  https://example.test/x  ',
    });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) expect(trimmed.data.url).toBe('https://example.test/x');

    const padded = recordSnapshotSchema.safeParse({ ...base, url: ' javascript:alert(1) ' });
    expect(padded.success).toBe(false);
  });
});
