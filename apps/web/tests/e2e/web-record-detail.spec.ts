import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 记录详情对话框（展示层细节）：键 / URL / 状态 / **本地化更新时间** / 关闭。
 *
 * 视觉巡检发现的真实不一致：表格「更新时间」已格式化（2026-10-31），详情里却直接显示
 * 原始 ISO（2026-10-31T00:00:00.000Z）——面向人的视图不该暴露机器格式。
 */
test.describe('记录详情对话框', () => {
  // 固定时区：跨日断言需要确定性（23:30Z 在 UTC+8 是次日）
  test.use({ timezoneId: 'Asia/Shanghai' });
  test('键/状态/URL 正确，更新时间本地化且原始值保留在 title', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const firstRow = page.locator('.records table tbody tr').first();
      const keyText = (await firstRow.locator('td').first().innerText()).trim();
      const statusText = (await firstRow.locator('td').nth(1).innerText()).trim();
      await page.locator('.records table tbody tr').first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      // 键作为对话框名称
      await expect(dialog).toContainText(keyText);

      // 更新时间：不得残留原始 ISO（T…Z）；原始值仍在 title 里
      const updatedRow = dialog.locator('.detail-grid dd').nth(4);
      const text = (await updatedRow.innerText()).trim();
      expect(text, '更新时间人类可读').not.toMatch(/T\d{2}:\d{2}:\d{2}/);
      expect(text).not.toContain('Z');
      expect(await updatedRow.getAttribute('title'), 'title 保留原始 ISO').toMatch(
        /^\d{4}-\d{2}-\d{2}T/,
      );

      // 用户界面不得泄漏技术术语（此前 label 直接写 linkedIds / legacy row）
      const dialogText = await dialog.innerText();
      expect(dialogText, '不泄漏 linkedIds 术语').not.toContain('linkedIds');
      expect(dialogText, '不泄漏「遗留行」内部叙述').not.toContain('遗留');

      // 状态与链接
      await expect(dialog.locator('.detail-grid')).toContainText(statusText);
      const href = await dialog.locator('.detail-grid dd a').first().getAttribute('href');
      expect(href, 'URL 为 http(s) 链接').toMatch(/^https?:\/\//);

      await dialog.getByRole('button', { name: '关闭' }).click();
      await expect(dialog).toBeHidden();
    } finally {
      teardown(booted);
    }
  });

  test('表格更新时间按本地时区格式化：跨日 23:30Z 显示次日（不再 UTC 截断）', async ({ page }) => {
    const booted = await boot('records');
    try {
      // 追加一条 UTC 跨日记录：2026-10-09T23:30Z = 上海 2026-10-10 07:30
      const ingest = await fetch(`${booted.base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: 'douban_records',
          entries: [
            {
              key: 'movie::424242',
              record: {
                id: 'tz-edge-1',
                url: 'https://movie.douban.com/subject/424242/',
                status: 2,
                rating: 8,
                updatedAt: '2026-10-09T23:30:00.000Z',
                linkedIds: {},
              },
            },
          ],
        }),
      });
      expect(ingest.ok, '跨日记录 ingest 成功').toBe(true);

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      const row = page.locator('.records table tbody tr').filter({ hasText: 'movie::424242' });
      await expect(row).toBeVisible({ timeout: 15_000 });
      const cells = await row.locator('td').allInnerTexts();
      const updatedCell = cells.at(-2) ?? '';
      expect(updatedCell, '本地时区跨日 = 10 月 10 日（非 UTC 的 10 月 9 日）').toContain('10日');
      expect(updatedCell, '不再是原始 ISO').not.toMatch(/T\d{2}:\d{2}/);
    } finally {
      teardown(booted);
    }
  });
});
