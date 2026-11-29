import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * WCAG 2.5.8 Target Size (Minimum, AA)：所有可见交互目标 ≥ 24×24 CSS px。
 * 内联在文本块中的链接属规范例外；数据表链接虽是独立目标，其行高 37px 已满足。
 */

test.describe('WCAG 2.5.8 目标尺寸', () => {
  test('所有可见交互元素 ≥ 24×24（内联文本链接豁免）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      const findSmallTargets = () =>
        page.evaluate(() => {
          const small: string[] = [];
          const selector =
            'button, a[href], input:not([type="hidden"]), select, textarea, [role="slider"], [tabindex]:not([tabindex="-1"])';
          for (const el of document.querySelectorAll(selector)) {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0)
              continue;
            if (rect.width >= 24 && rect.height >= 24) continue;
            const parentText = (el.parentElement?.textContent ?? '').trim();
            const ownText = (el.textContent ?? '').trim();
            // 2.5.8 例外：内联在文本块中的链接
            if (el.tagName === 'A' && parentText.length > ownText.length + 8) continue;
            small.push(
              `${el.tagName.toLowerCase()} "${ownText.slice(0, 12)}" ${Math.round(rect.width)}×${Math.round(rect.height)}`,
            );
          }
          return small;
        });

      expect(await findSmallTargets(), '电影视图（墙 + 标注 chips）').toEqual([]);

      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      expect(await findSmallTargets(), '详情抽屉（标注 chips / 按钮）').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('.mv-drawer')).toBeHidden();

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      await expect(page.getByRole('dialog', { name: '添加条目' })).toBeVisible();
      expect(await findSmallTargets(), '创建对话框').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '添加条目' })).toBeHidden();

      // boot('movies') 只种电影；记录镜像另需一份记录种子
      await fetch(`${booted.base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: 'douban_records',
          entries: [1, 2, 3].map((index) => ({
            key: `movie::100000${index}`,
            record: {
              url: `https://movie.douban.com/subject/${100000 + index}/`,
              status: 2,
              rating: 8,
              updatedAt: '2026-10-31T00:00:00.000Z',
              linkedIds: {},
            },
          })),
        }),
      });
      // 库列表在首屏已缓存：ingest 之后需要重载才能看到新库
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });
      expect(await findSmallTargets(), '记录视图（表格链接 / 分页）').toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});
