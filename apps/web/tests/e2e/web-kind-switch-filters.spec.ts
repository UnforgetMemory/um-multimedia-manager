/**
 * 切类型时清空「上一个类型专属筛选」的 e2e 守卫。
 *
 * 行为已存在（`useMediaClientFilters` 里 watch kind → clearClientFilters），但此前
 * **没有任何端到端测试**。而它防的是一个很实际的死角：
 * 音乐页选了题材「摇滚」，切到图书页——若不清空，请求仍带 `genres=摇滚`，
 * 图书页会返回空列表，而面板里连「摇滚」这个 chip 都不存在，用户**无从取消**。
 */
import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

const createMedia = async (
  base: string,
  kind: string,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<void> => {
  await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, title, ...extra }),
  });
};

test.describe('切类型清空类型专属筛选', () => {
  test('音乐页选题材后切图书：请求不再带 genres，面板 chip 也未选中', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'music', '摇滚专辑', { genres: ['摇滚'] });
      await createMedia(booted.base, 'book', '小说集', { genres: ['小说'] });

      const requests: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'GET' && request.url().includes('/api/media')) {
          requests.push(request.url());
        }
      });

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      const kindGroup = page.getByRole('group', { name: '类型' });
      await kindGroup.getByRole('button', { name: '音乐' }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1);

      // 选题材（筛选实时生效）
      await page.locator('[data-filter-trigger]').click();
      const panel = page.getByRole('dialog');
      const rock = panel.locator('[data-genre-filter="摇滚"]');
      await expect(rock).toBeVisible();
      await rock.click();
      await expect(rock).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');

      // 切到图书：请求必须**不带** genres
      await kindGroup.getByRole('button', { name: '图书' }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 10_000 });
      const lastRequest = requests.at(-1) ?? '';
      expect(lastRequest, '切类型后不应再带 genres').not.toContain('genres=');
      expect(lastRequest).toContain('kind=book');

      // 面板里旧类型的 chip 不复存在（说明是清空而非「隐藏但仍生效」）
      await page.locator('[data-filter-trigger]').click();
      await expect(page.getByRole('dialog').locator('[data-genre-filter="摇滚"]')).toHaveCount(0);
      const bookChip = page.getByRole('dialog').locator('[data-genre-filter="小说"]');
      await expect(bookChip).toHaveAttribute('aria-pressed', 'false');
    } finally {
      teardown(booted);
    }
  });
});
