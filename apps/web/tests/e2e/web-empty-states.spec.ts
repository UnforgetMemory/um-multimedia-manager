import { test, expect } from '@playwright/test';
import { boot, closeMediaFilters, openMediaFilters, teardown } from './ui-probe-helpers';

/**
 * 空态「清空筛选」的**键盘可达 + 生效**：
 * 墙与记录表格在无匹配结果时都提供清空动作；用户不该被空态困住，
 * 且动作必须是真按钮（Tab/Enter 可达），而不是只能用鼠标的提示文字。
 */

test.describe('空态清空筛选（键盘）', () => {
  test('墙：无匹配 → 清空筛选按钮可聚焦，Enter 恢复列表', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await openMediaFilters(page);
      const search = page.locator('.mv-filter-dialog input[type="search"]');
      await search.fill('zzz-no-match-任何标题都不匹配');
      await closeMediaFilters(page);
      await expect(page.getByText('没有匹配的条目')).toBeVisible({ timeout: 10_000 });

      const clear = page.getByRole('button', { name: '清除筛选条件' }).first();
      await expect(clear, '空态提供清空筛选动作').toBeVisible();
      await clear.focus();
      await expect(clear, '动作可聚焦（Tab 可达）').toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.mv-wall .mv-card'), '清空后列表恢复').toHaveCount(2, {
        timeout: 10_000,
      });
      await openMediaFilters(page);
      await expect(search).toHaveValue('');
      await closeMediaFilters(page);
    } finally {
      teardown(booted);
    }
  });

  test('记录镜像：无匹配 → 清空筛选可聚焦，Enter 恢复行', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const search = page.locator('.records .filters input[type="search"]');
      await search.fill('zzz-no-match-任何键都不匹配');
      const emptyCell = page.locator('.records table tbody td').filter({ hasText: '暂无记录' });
      await expect(emptyCell.first(), '表格空态').toBeVisible({ timeout: 10_000 });

      const clear = page.getByRole('button', { name: '清除筛选条件' }).first();
      await expect(clear, '空态提供清空筛选动作').toBeVisible();
      await clear.focus();
      await expect(clear, '动作可聚焦（Tab 可达）').toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.records table tbody tr'), '清空后行恢复').toHaveCount(3, {
        timeout: 10_000,
      });
      await expect(search).toHaveValue('');
    } finally {
      teardown(booted);
    }
  });
});
