/**
 * 删除撤销（ADR-130）：删除后 6 秒内点 toast「撤销」重建 media/links/marks。
 * 用星际穿越（两个标注）验证 marks 定义未删、关联恢复。
 */
import { test, expect } from '@playwright/test';
import { boot, cardWith, teardown, wallCards } from './web-movies-harness';

test.describe('删除撤销', () => {
  test('删除 → toast 撤销 → 卡片/关联/打标恢复', async ({ page }) => {
    const booted = await boot();
    const apiBase = `http://127.0.0.1:${booted.serverPort}`;
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await cardWith(page, '星际穿越').click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '删除' }).click();
      const dialog = page.getByRole('dialog', { name: '删除这个条目？' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '删除', exact: true }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden({ timeout: 15_000 });
      await expect(wallCards(page)).toHaveCount(1);

      // 点 toast 行动按钮
      await page.getByRole('button', { name: '撤销' }).click();
      await expect(page.getByText('已恢复「星际穿越」')).toBeVisible({ timeout: 15_000 });
      await expect(wallCards(page)).toHaveCount(2);
      await expect(cardWith(page, '星际穿越')).toBeVisible();

      const detail = await fetch(`${apiBase}/api/media/${booted.seeded.interstellarId}`);
      // 重建是新主体，旧 id 必然 404；按标题从列表确认新主体存在
      expect(detail.status).toBe(404);
      const list = (await (
        await fetch(`${apiBase}/api/media?q=${encodeURIComponent('星际穿越')}`)
      ).json()) as {
        total: number;
        entries: Array<{ media: { id: string; title: string }; marks: Array<{ name: string }> }>;
      };
      expect(list.total).toBe(1);
      expect(list.entries[0]?.media.title).toBe('星际穿越');
      expect(list.entries[0]?.marks.map((mark) => mark.name).sort()).toEqual(
        ['诺兰导演', '高分经典'].sort(),
      );

      const marks = (await (await fetch(`${apiBase}/api/marks`)).json()) as {
        marks: Array<{ name: string; usageCount: number }>;
      };
      expect(marks.marks.map((mark) => mark.usageCount).sort()).toEqual([1, 1]);
    } finally {
      teardown(booted);
    }
  });
});
