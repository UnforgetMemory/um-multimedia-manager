import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 记录 URL 的 href 安全绑定（UI 侧纵深防御）。
 *
 * 服务端契约已拒绝非 http(s) 的 ingest；但**历史库/被篡改的库**仍可能有
 * `javascript:`/`data:` 行。这里用 route 注入这类 legacy 数据，断言 UI 绝不把它
 * 渲染成可点击链接，而是降级为纯文本「—」。
 */
test.describe('记录 URL 安全渲染', () => {
  test('legacy 危险 scheme 记录不渲染成链接；安全记录照常可点', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.route('**/api/records**', async (route) => {
        const response = await route.fetch();
        const json = (await response.json()) as {
          entries?: Array<{ key: string; record: { url: string } }>;
        };
        if (json.entries && json.entries.length >= 3) {
          json.entries[0]!.record.url = 'javascript:alert(1)';
          json.entries[1]!.record.url = 'data:text/html,<script>alert(1)</script>';
        }
        await route.fulfill({ response, json });
      });

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      // 全局：不得出现可执行 href
      await expect(page.locator('a[href^="javascript:"]'), '无 javascript: href').toHaveCount(0);
      await expect(page.locator('a[href^="data:"]'), '无 data: href').toHaveCount(0);

      // 表格：只有安全那条有链接；另外两条降级为「—」
      await expect(page.locator('.records table a[target="_blank"]')).toHaveCount(1);
      await expect(page.locator('.records table tbody')).toContainText('—');

      // 安全行详情：链接存在且是 http(s)
      const safeRow = page.locator('.records table tbody tr').filter({ has: page.locator('a') });
      await safeRow.click();
      const detail = page.locator('.detail-grid');
      await expect(detail).toBeVisible();
      const safeHref = await detail.locator('a').getAttribute('href');
      expect(safeHref, '详情链接为 http(s)').toMatch(/^https?:\/\//);
      await page.keyboard.press('Escape');
      await expect(detail).toBeHidden();

      // 危险行详情：不渲染链接（纯文本「—」）
      await page.locator('.records table tbody tr').first().click();
      await expect(page.locator('.detail-grid')).toBeVisible();
      await expect(page.locator('.detail-grid dd a'), '危险 URL 不渲染成链接').toHaveCount(0);
      await expect(page.locator('.detail-grid dd').first()).toContainText('—');
    } finally {
      teardown(booted);
    }
  });
});
