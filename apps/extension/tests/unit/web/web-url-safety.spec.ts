import { test, expect } from '@playwright/test';
import { safeRecordUrl } from '@umm/web/url-safety';

/**
 * 记录 URL 的安全绑定（href sink 前最后一道闸）。
 *
 * 服务端 ingest 已收紧为 http(s)，但**旧库/被篡改的行**仍可能带可执行 scheme；
 * 绑定进 `<a href>` 就是可点击 XSS。这里钉住 allowlist 行为。
 */
test.describe('记录 URL 安全绑定', () => {
  test('http(s) 通过并规范化', () => {
    expect(safeRecordUrl('https://movie.douban.com/subject/1292052/')).toBe(
      'https://movie.douban.com/subject/1292052/',
    );
    expect(safeRecordUrl('  http://example.test/a  ')).toBe('http://example.test/a');
    // URL 解析器会剔除换行/制表符：这里也必须先归一，避免绕过 allowlist
    expect(safeRecordUrl('htt\nps://example.test/x')).toBe('https://example.test/x');
    expect(safeRecordUrl('HTTPS://EXAMPLE.TEST/Y')).toBe('https://example.test/Y');
  });

  test('可执行/危险 scheme 一律拒绝', () => {
    for (const unsafe of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.test/uuid',
      'filesystem:https://example.test/temporary/x',
      'ftp://example.test/x',
      '/relative/path',
      'example.test/no-scheme',
      'not a url',
    ]) {
      expect(safeRecordUrl(unsafe), unsafe).toBeNull();
    }
  });

  test('空值/非字符串边界安全返回 null', () => {
    expect(safeRecordUrl('')).toBeNull();
    expect(safeRecordUrl(null)).toBeNull();
    expect(safeRecordUrl(undefined)).toBeNull();
  });
});
