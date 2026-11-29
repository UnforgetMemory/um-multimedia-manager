import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 错误态可恢复（从 web-ui-invariants.spec.ts 拆出：原文件超过 600 行尺寸门禁）。
 *
 * 纪律：取数失败时横幅如实上报、给「重试」出路，且**不得谎报空库**（失败 ≠ 库里没有）。
 */
test.describe('错误态可恢复', () => {
  test('电影：接口失败显示错误横幅与「重试」，恢复后重试即清空错误', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.route('**/api/media**', (route) => route.abort());
      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      const alert = page.locator('main [role="alert"]').first();
      await expect(alert, '电影接口失败显示错误横幅').toBeVisible({ timeout: 15_000 });
      const retry = alert.getByRole('button', { name: '重试' });
      await expect(retry, '错误横幅带重试按钮（错误态不是死胡同）').toBeVisible();

      // 数据面失败 ≠ 库是空的：不得显示「还没有条目」（谎报空库），要给失败态与重试
      await expect(page.getByText('条目加载失败'), '失败态标题').toBeVisible();
      await expect(page.getByText('还没有条目'), '不得谎报空库').toHaveCount(0);
      const heroTexts = await page.locator('.mv-hero-stats b').allTextContents();
      expect(
        heroTexts.every((text) => text === '—'),
        `失败时 hero 不报 0：${heroTexts.join('/')}`,
      ).toBe(true);

      await page.unroute('**/api/media**');
      await retry.click();
      await expect(alert, '重试后错误横幅消失').toBeHidden({ timeout: 15_000 });
    } finally {
      teardown(booted);
    }
  });

  test('记录镜像：库列表失败后重试可恢复出表格', async ({ page }) => {
    const booted = await boot('records');
    try {
      // 首屏引导就失败：库列表请求被 abort ⇒ error 状态成立
      await page.route('**/api/stores**', (route) => route.abort());
      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('button[data-view="records"]').click();
      // 记录页的横幅挂在 .layout 之外（页面级，role=alert 出现即播报）
      const alert = page.locator('[role="alert"]').first();
      await expect(alert, '库列表失败显示错误横幅').toBeVisible({ timeout: 15_000 });
      const retry = alert.getByRole('button', { name: '重试' });
      await expect(retry, '错误横幅带重试按钮').toBeVisible();

      // 取不到 ≠ 库里没有：表格区域必须给失败态（而不是「该库暂无记录」），计数显示 —
      await expect(page.getByText('记录加载失败'), '失败态文案').toBeVisible();
      await expect(page.getByText('该库暂无记录'), '不得谎报记录为空').toHaveCount(0);
      expect(
        (await page.locator('.filters .muted').first().textContent())?.trim(),
        '失败时计数显示 —',
      ).toBe('—');

      await page.unroute('**/api/stores**');
      await retry.click();
      await expect(page.locator('.records table tbody tr'), '重试后记录表回来').toHaveCount(3, {
        timeout: 15_000,
      });
      await expect(alert, '重试后不再显示错误').toBeHidden({ timeout: 10_000 });
    } finally {
      teardown(booted);
    }
  });
});
