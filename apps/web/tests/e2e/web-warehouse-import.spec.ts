/**
 * 备份导入/恢复端到端（ADR-126）：导出 → 删空 → 导入 → 媒体/标注回灌。
 *
 * 用同一真 server 完成 round-trip：先下载备份，再经 API 删除两条媒体（保留 marks 定义），
 * 然后从数据仓库选择备份文件、确认增量导入，最后回电影墙验证卡片与打标。
 */
import { test, expect } from '@playwright/test';
import { boot, cardWith, teardown, wallCards } from './web-movies-harness';

test.describe('媒体库备份导入', () => {
  test('导出 → 删空 → 导入：媒体/links/marks 回灌且不覆盖', async ({ page }) => {
    const booted = await boot();
    const apiBase = `http://127.0.0.1:${booted.serverPort}`;
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.wh-head')).toBeVisible({ timeout: 15_000 });

      // 1) 下载备份
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: '导出备份' }).click();
      const download = await downloadPromise;
      const backupPath = await download.path();
      expect(backupPath).toBeTruthy();

      // 2) 通过 server API 删空两个媒体（marks 定义保留，usage 归零）
      for (const id of [booted.seeded.interstellarId, booted.seeded.oppenheimerId]) {
        const response = await fetch(`${apiBase}/api/media/${id}?expectedVersion=1`, {
          method: 'DELETE',
        });
        expect(response.status).toBe(204);
      }
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.wh-stat').first()).toContainText('0', { timeout: 15_000 });

      // 3) 选备份文件 → 确认导入
      await page.locator('input[type="file"]').setInputFiles(backupPath!);
      const dialog = page.getByRole('dialog', { name: '导入媒体库备份？' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '导入', exact: true }).click();
      await expect(page.getByText('导入完成：新增 2、跳过 0、失败 0')).toBeVisible({
        timeout: 15_000,
      });

      // 4) 概览恢复；回电影墙验证卡片与标记
      await expect(page.locator('.wh-stat').first()).toContainText('2');
      const marks = (await (await fetch(`${apiBase}/api/marks`)).json()) as {
        marks: Array<{ name: string; usageCount: number }>;
      };
      expect(marks.marks).toHaveLength(2);
      expect(marks.marks.map((mark) => mark.usageCount).sort()).toEqual([1, 1]);

      await page.locator('button[data-view="movies"]').click();
      await expect(wallCards(page)).toHaveCount(2);
      await cardWith(page, '星际穿越').click();
      await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.mv-drawer')).toContainText('星际穿越');
      await expect(
        page.locator('.mv-drawer').getByRole('button', { name: /诺兰导演/ }),
      ).toHaveAttribute('aria-pressed', 'true');
    } finally {
      teardown(booted);
    }
  });
});
