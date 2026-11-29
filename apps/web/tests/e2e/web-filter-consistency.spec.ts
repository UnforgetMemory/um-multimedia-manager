import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 编辑后条目是否仍在墙上（筛选一致性）。
 *
 * 真实缺陷：筛选已下沉到服务端（§89），但编辑发生在客户端。按标注筛选后打开某片
 * 取消该标注，`applyUpdated` 只原地替换 → **卡片仍挂在墙上**，total 也不变，
 * 直到手动刷新才消失。
 */
test.describe('编辑后与筛选保持一致', () => {
  test('按标注筛选时取消该标注：卡片从墙上移除', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      // 建标注并只打到「星际穿越」上
      await page.evaluate(async () => {
        const markRes = await fetch('/api/marks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: '筛选用标注' }),
        });
        const mark = ((await markRes.json()) as { mark: { id: string } }).mark;
        const list = await fetch(`/api/media?q=${encodeURIComponent('星际穿越')}`);
        const body = (await list.json()) as { entries: Array<{ media: { id: string } }> };
        const mediaId = body.entries[0]?.media.id ?? '';
        await fetch(`/api/media/${mediaId}/marks`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ markIds: [mark.id] }),
        });
      });

      // 重新载入让新标注/打标生效，再通过筛选面板勾选该标注
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('[data-filter-trigger]').click();
      const panel = page.getByRole('dialog');
      await expect(panel).toBeVisible();
      const debug = await panel.evaluate((el) => ({
        title: el.getAttribute('aria-label') ?? el.querySelector('h2')?.textContent ?? '',
        marks: Array.from(el.querySelectorAll('[data-mark-filter]')).map((c) => ({
          text: (c.textContent ?? '').trim(),
          id: c.getAttribute('data-mark-filter'),
        })),
        buttons: Array.from(el.querySelectorAll('button')).map((b) =>
          (b.textContent ?? '').trim().slice(0, 20),
        ),
      }));
      console.log('[filter-dialog]', JSON.stringify(debug));
      const chip = panel.locator('[data-mark-filter]').filter({ hasText: '筛选用标注' });
      await expect(chip).toBeVisible({ timeout: 10_000 });
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      // 筛选实时生效；「完成」只负责关闭
      await panel.getByRole('button', { name: '完成' }).click();
      await expect(panel).toBeHidden();

      await expect(page.locator('.mv-wall .mv-card'), '筛选后只剩一部').toHaveCount(1, {
        timeout: 10_000,
      });
      await expect(page.locator('.mv-wall .mv-card')).toContainText('星际穿越');

      // 打开详情，取消该标注（点已选中 chip）
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '筛选用标注', exact: true }).click();

      // 关键断言：不再满足筛选的卡片必须消失
      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(page.locator('.mv-wall .mv-card'), '取消标注后卡片应消失').toHaveCount(0, {
        timeout: 15_000,
      });
    } finally {
      teardown(booted);
    }
  });
});
