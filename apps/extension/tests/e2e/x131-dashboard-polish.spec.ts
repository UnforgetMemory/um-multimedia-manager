import type { Page } from '@playwright/test';
import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X131 — 概览仪表台打磨回归。
 *
 * 覆盖：
 * 1) 图表/KPI 卡片无伪按钮语义，图表 SVG 保持键盘可达；
 * 2) 1920 宽屏：内容区加宽、图表卡等高尚、页面无横向溢出；
 * 3) 平台分布：去字母徽标，provider 标题作为 20/700 艺术主标（深色主题换色）。
 */

const optionsUrl = (id: string): string => `chrome-extension://${id}/options.html#/overview`;

/** 写入几条记录，让平台分布卡有数据（复用运行时消息，不碰 DB 实现）。 */
async function seedRecords(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const now = Date.now();
    const items = [
      { store: 'douban_records', key: 'movie::e2e-131-a', status: 2, rating: 8 },
      { store: 'douban_records', key: 'tv::e2e-131-b', status: 3, rating: 7 },
      { store: 'imdb_records', key: 'movie::e2e-131-c', status: 2, rating: 9 },
      { store: 'neodb_records', key: 'book::e2e-131-d', status: 1, rating: 0 },
    ];
    for (const item of items) {
      await chrome.runtime.sendMessage({
        type: 'DB_PUT',
        payload: {
          storeName: item.store,
          key: item.key,
          record: {
            url: `https://example.com/${item.key}`,
            status: item.status,
            rating: item.rating,
            updatedAt: new Date(now - 86400000).toISOString(),
            linkedIds: {},
          },
        },
      });
    }
  });
}

test.describe('概览仪表台打磨', () => {
  test('图表/KPI 卡片无伪按钮语义，图表 SVG 可键盘聚焦', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await expect(extPage.locator('[data-dashboard-card]').first()).toBeVisible({
      timeout: 30_000,
    });

    await expect(
      extPage.locator('button[data-dashboard-card], [data-dashboard-card][role="button"]'),
      '展示卡片不应冒充按钮',
    ).toHaveCount(0);
    await expect(
      extPage.locator('[data-dashboard-card][aria-pressed]'),
      '展示卡片不应声明选中状态',
    ).toHaveCount(0);
    await expect(
      extPage.locator('[data-dashboard-card][tabindex]'),
      '展示卡片不应占用键盘焦点',
    ).toHaveCount(0);

    const chart = extPage.locator('[data-analytics-trend] svg');
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('tabindex', '0');
    await chart.focus();
    await expect(chart).toBeFocused();
    await extPage.keyboard.press('Tab');
    await expect(chart).not.toBeFocused();
    await extPage.keyboard.press('Shift+Tab');
    await expect(chart, '图表 SVG 应可通过键盘重新聚焦').toBeFocused();
    await extPage.keyboard.press('ArrowLeft');
    await expect(extPage.locator('[data-analytics-trend] [data-chart-tooltip]')).toBeVisible();
    await extPage.keyboard.press('Escape');
    await expect(extPage.locator('[data-analytics-trend] [data-chart-tooltip]')).toBeHidden();
  });

  test('1920 宽屏：内容加宽、同排图表卡等高、无横向溢出', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 1920, height: 1080 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({ timeout: 30_000 });
    await extPage.waitForTimeout(500);

    const metrics = await extPage.evaluate(() => {
      const main = document.querySelector('main');
      const trend = document
        .querySelector('[data-analytics-trend]')
        ?.closest('[data-dashboard-card]');
      const donuts = [...document.querySelectorAll('[data-analytics-donut]')];
      const status = donuts[0]?.closest('[data-dashboard-card]');
      const types = donuts[1]?.closest('[data-dashboard-card]');
      const rect = (el: Element | null | undefined) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { width: Math.round(r.width), height: Math.round(r.height) };
      };
      return {
        mainWidth: main ? Math.round(main.getBoundingClientRect().width) : 0,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        trend: rect(trend),
        status: rect(status),
        types: rect(types),
      };
    });

    expect(metrics.overflowX, '宽屏不应横向溢出').toBe(false);
    expect(metrics.mainWidth, '内容区应在宽屏加宽（> 1200px）').toBeGreaterThan(1200);
    expect(metrics.trend, '趋势卡应存在').not.toBeNull();
    expect(metrics.status, '状态卡应存在').not.toBeNull();
    expect(metrics.types, '类型卡应存在').not.toBeNull();
    expect(metrics.trend!.height, '同排图表卡应等高（网格 stretch）').toBe(metrics.status!.height);
    expect(metrics.types!.height).toBe(metrics.status!.height);
    expect(metrics.trend!.width, '趋势卡应占两列（更宽）').toBeGreaterThan(metrics.status!.width);
  });

  test('平台分布：无字母徽标，provider 标题 20/700 艺术主标，深色换色', async ({
    extPage,
    extensionId,
  }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await seedRecords(extPage);
    await extPage.reload({ waitUntil: 'load' });
    await extPage.getByRole('button', { name: '平台分布', exact: true }).click();
    await expect(extPage.locator('[data-platform-card]').first()).toBeVisible({
      timeout: 30_000,
    });

    const cards = extPage.locator('[data-platform-card]');
    expect(await cards.count(), '种子数据后应有平台卡').toBeGreaterThanOrEqual(2);

    const first = cards.first();
    // 无字母徽标：旧实现有一个 40×40 的 w-10 色块
    expect(await first.locator('[class*="w-10"]').count(), '平台卡不应再有字母徽标').toBe(0);

    const title = first.locator('[data-platform-title]');
    await expect(title).toBeVisible();
    const style = await title.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        fontFamily: s.fontFamily,
        color: s.color,
      };
    });
    expect(style.fontSize, 'provider 标题应为 720p/基础档 20px 主标').toBe('20px');
    expect(style.fontWeight, 'provider 标题应为 700').toBe('700');
    expect(style.fontFamily.toLowerCase(), '标题应使用 display 字体').toMatch(
      /georgia|serif|songti/,
    );
    expect(style.color, '标题应有平台品牌色').not.toBe('rgb(0, 0, 0)');

    // 深色主题：色相亮度令牌变化，标题颜色应重算
    await extPage.evaluate(() =>
      localStorage.setItem('umm:appearance', JSON.stringify({ theme: 'dark' })),
    );
    await extPage.reload({ waitUntil: 'load' });
    await extPage.getByRole('button', { name: '平台分布', exact: true }).click();
    await expect(extPage.locator('[data-platform-title]').first()).toBeVisible({
      timeout: 30_000,
    });
    const darkColor = await extPage
      .locator('[data-platform-title]')
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(darkColor, '深色主题下标题色应随令牌变化').not.toBe(style.color);
  });
});
