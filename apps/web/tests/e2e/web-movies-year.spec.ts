/**
 * 年份筛选 + 服务端 facets（ADR-127）。
 *
 * 选项来自 `/api/media/facets`（不是已加载页），选中后走 `GET /api/media?year=`；
 * 清除后恢复全库。种子 2014/2023 两部电影。
 */
import { test, expect } from '@playwright/test';
import { boot, cardWith, teardown, wallCards } from './web-movies-harness';
import { closeMediaFilters, openMediaFilters } from './ui-probe-helpers';

test.describe('年份筛选（facets）', () => {
  test('年份选项来自 facets；2014/2023 精确命中；清除恢复', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await openMediaFilters(page);
      const panel = page.locator('.mv-filter-dialog');

      const year = panel.getByRole('combobox', { name: '年份' });
      await year.click();
      await page.getByRole('listbox').getByRole('option', { name: '2014' }).click();
      await expect(wallCards(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(cardWith(page, '星际穿越')).toBeVisible();
      await expect(cardWith(page, '奥本海默')).toHaveCount(0);

      // 清除筛选（年份也属于清除范围）
      await panel.getByRole('button', { name: '清除筛选条件' }).click();
      await expect(wallCards(page)).toHaveCount(2);

      await year.click();
      await page.getByRole('listbox').getByRole('option', { name: '2023' }).click();
      await expect(wallCards(page)).toHaveCount(1);
      await expect(cardWith(page, '奥本海默')).toBeVisible();
      await expect(cardWith(page, '星际穿越')).toHaveCount(0);

      // 年代：2010–2019 命中星际穿越；2020–2029 命中奥本海默
      await panel.getByRole('button', { name: '清除筛选条件' }).click();
      await expect(wallCards(page)).toHaveCount(2);
      const decade = panel.getByRole('combobox', { name: '年代' });
      await decade.click();
      await page.getByRole('listbox').getByRole('option', { name: '2010–2019' }).click();
      await expect(wallCards(page)).toHaveCount(1);
      await expect(cardWith(page, '星际穿越')).toBeVisible();
      await decade.click();
      await page.getByRole('listbox').getByRole('option', { name: '2020–2029' }).click();
      await expect(wallCards(page)).toHaveCount(1);
      await expect(cardWith(page, '奥本海默')).toBeVisible();

      // 排序：年份倒序，2023 在前
      await panel.getByRole('button', { name: '清除筛选条件' }).click();
      await expect(wallCards(page)).toHaveCount(2);
      await panel.getByRole('combobox', { name: '排序' }).click();
      await page.getByRole('listbox').getByRole('option', { name: '年份' }).click();
      await expect(wallCards(page).first()).toContainText('奥本海默', { timeout: 15_000 });

      await closeMediaFilters(page);
    } finally {
      teardown(booted);
    }
  });
});
