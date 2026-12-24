/**
 * 媒体库备份导出（ADR-125）端到端。
 *
 * 真 server 种子 → 数据仓库点「导出备份」→ 浏览器下载 JSON → 解析断言
 * marks/media/links/markIds。放在仓库视图：备份是数据运维动作，且不占首屏。
 */
import fs from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { boot, teardown, wallCards } from './web-movies-harness';

interface Backup {
  formatVersion: number;
  exportedAt: string;
  marks: Array<{ id: string; name: string }>;
  media: Array<{
    media: { title: string | null };
    links: Array<{ platform: string; providerId: string }>;
    markIds: string[];
  }>;
}

test.describe('媒体库备份导出', () => {
  test('下载 JSON：marks 定义 + media/links/markIds 完整', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.wh-head')).toBeVisible({ timeout: 15_000 });

      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: '导出备份' }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/^umm-media-backup-.*\.json$/);

      const filePath = await download.path();
      expect(filePath).toBeTruthy();
      const backup = JSON.parse(await fs.readFile(filePath!, 'utf8')) as Backup;

      expect(backup.formatVersion).toBe(1);
      expect(Date.parse(backup.exportedAt)).not.toBeNaN();
      expect(backup.marks).toHaveLength(2);
      expect(backup.marks.map((mark) => mark.name).sort()).toEqual(['诺兰导演', '高分经典'].sort());
      expect(backup.media).toHaveLength(2);

      const interstellar = backup.media.find((item) => item.media.title === '星际穿越');
      expect(interstellar?.links).toEqual([
        expect.objectContaining({ platform: 'tmdb', providerId: '157336' }),
      ]);
      expect(interstellar?.markIds.sort()).toEqual(
        [booted.seeded.nolanMarkId, booted.seeded.classicMarkId].sort(),
      );

      const oppenheimer = backup.media.find((item) => item.media.title === '奥本海默');
      expect(oppenheimer?.links).toEqual([
        expect.objectContaining({ platform: 'tmdb', providerId: '872585' }),
      ]);
      expect(oppenheimer?.markIds).toEqual([]);

      await expect(page.getByText('已导出 2 个条目')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });
});
