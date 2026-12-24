/**
 * 媒体条目 CAS 删除（ADR-123）端到端。
 *
 * 从 `web-movies.spec.ts` 拆出：新增用例后单 spec 触达 600 行尺寸门禁；
 * boot/种子/卡片定位器在 `web-movies-harness.ts`（非 spec，不会被单独收集）。
 */
import { test, expect } from '@playwright/test';
import { boot, cardWith, teardown, wallCards } from './web-movies-harness';

test.describe('媒体条目删除（CAS）', () => {
  test('二次确认 → 卡片/统计消失 → 详情 hash 清理 → 平台标识释放', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await cardWith(page, '奥本海默').click();
      await expect(page.locator('.mv-drawer')).toBeVisible();

      const drawer = page.locator('.mv-drawer');
      const dialog = page.getByRole('dialog', { name: '删除这个条目？' });
      await drawer.getByRole('button', { name: '删除' }).click();
      await expect(dialog).toBeVisible();

      // 取消不删除，抽屉仍在
      await dialog.getByRole('button', { name: '取消' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      await expect(wallCards(page)).toHaveCount(2);

      await drawer.getByRole('button', { name: '删除' }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '删除', exact: true }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden({ timeout: 15_000 });
      await expect(wallCards(page)).toHaveCount(1);
      await expect(cardWith(page, '奥本海默')).toHaveCount(0);
      await expect(page.locator('.mv-hero-stats b').first()).toHaveText('1');
      await expect
        .poll(() => page.evaluate(() => window.location.hash), { timeout: 5_000 })
        .toBe('');

      // server 侧：主体已删；平台标识已释放，可重新挂到新主体
      // booted.base 带尾斜杠（页面用）；API 直连用无斜杠源，避免 //api 落静态回落。
      const apiBase = `http://127.0.0.1:${booted.serverPort}`;
      expect((await fetch(`${apiBase}/api/media/${booted.seeded.oppenheimerId}`)).status).toBe(404);
      const reuse = await fetch(`${apiBase}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'movie',
          title: '复用平台标识',
          links: [{ platform: 'tmdb', providerId: '872585' }],
        }),
      });
      expect(reuse.status).toBe(201);
    } finally {
      teardown(booted);
    }
  });
});
