import { test, expect } from '@playwright/test';
import { boot, teardown, closeMediaFilters, openMediaFilters } from './ui-probe-helpers';

/**
 * 超长/无断点文本压力回归（真实数据边界：title ≤512、comment ≤5000、URL 无上限）。
 *
 * 实测缺陷（本轮修复）：180 字符无断点标题把详情抽屉内部撑出 ~2900px 横向溢出；
 * 长标题 toast 文本溢出 toast 容器；海报占位文字灌满整张海报。
 */
test.describe('超长文本不破版面', () => {
  test('超长标题：抽屉/卡片/创建 toast 均无横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const longTitle = 'A'.repeat(180);
      const seed = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'movie',
          title: longTitle,
          year: 2026,
          links: [{ platform: 'tmdb', providerId: 'long-title-1' }],
        }),
      });
      expect(seed.ok, '超长标题媒体创建成功（契约允许 ≤512）').toBe(true);

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      const card = page.locator('.mv-wall .mv-card').filter({ hasText: 'AAAA' }).first();
      await expect(card).toBeVisible({ timeout: 15_000 });

      const pageOverflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await pageOverflow(), '墙无横向页面滚动').toBe(0);

      // 卡片标题靠 2 行 clamp 截断（无断点词会让 scrollWidth 变大，但页面不滚且视觉截断）
      const cardTitleStyle = await card.locator('.title').evaluate((el) => ({
        clamp: getComputedStyle(el).webkitLineClamp,
        overflow: getComputedStyle(el).overflow,
      }));
      expect(cardTitleStyle.clamp, '卡片标题 2 行截断').toBe('2');
      expect(cardTitleStyle.overflow, '卡片标题裁切溢出').toBe('hidden');

      await card.click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      const metrics = await page.evaluate(() => {
        const panel = document.querySelector('.mv-drawer');
        const title = panel?.querySelector('h2');
        const fallback = panel?.querySelector('.big-poster .fallback');
        return {
          panelOverflow: panel ? panel.scrollWidth - panel.clientWidth : null,
          titleOverflow: title ? title.scrollWidth - title.clientWidth : null,
          fallbackClamp: fallback ? getComputedStyle(fallback).webkitLineClamp : null,
          fallbackOverflow: fallback ? getComputedStyle(fallback).overflow : null,
        };
      });
      expect(metrics.panelOverflow, '抽屉内部无横向溢出').toBe(0);
      expect(metrics.titleOverflow, '抽屉标题换行').toBeLessThanOrEqual(2);
      expect(metrics.fallbackClamp, '海报占位最多 3 行').toBe('3');
      expect(metrics.fallbackOverflow, '海报占位裁切溢出').toBe('hidden');
      expect(await pageOverflow(), '抽屉打开时页面无横向滚动').toBe(0);

      // 创建同款长标题 → toast 文本必须留在 toast 容器内
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await dialog.waitFor();
      await page.locator('#mv-create-title').fill(`${longTitle}B`);
      await page.locator('#mv-create-provider').fill('long-title-2');
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      const toast = page.locator('[data-tone]').first();
      await expect(toast).toBeVisible({ timeout: 15_000 });
      const toastMetrics = await toast.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return {
          overflow: el.scrollWidth - el.clientWidth,
          right: Math.round(rect.right),
          viewport: window.innerWidth,
        };
      });
      expect(toastMetrics.overflow, 'toast 文本不溢出容器').toBeLessThanOrEqual(1);
      expect(toastMetrics.right, 'toast 不越出视口').toBeLessThanOrEqual(toastMetrics.viewport);
    } finally {
      teardown(booted);
    }
  });

  test('超长 URL 记录：详情对话框不横向溢出，链接可换行', async ({ page }) => {
    const booted = await boot('records');
    try {
      const longUrl = `https://example.test/${'x'.repeat(300)}`;
      const ingest = await fetch(`${booted.base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: 'douban_records',
          entries: [
            {
              key: 'movie::999000',
              record: {
                id: 'long-url-1',
                url: longUrl,
                status: 2,
                rating: 5,
                updatedAt: '2026-10-31T00:00:00.000Z',
                linkedIds: {},
              },
            },
          ],
        }),
      });
      expect(ingest.ok, '超长 URL 记录 ingest 成功').toBe(true);

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(4, { timeout: 15_000 });
      await page.locator('.records table tbody tr').filter({ hasText: 'movie::999000' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      const metrics = await page.evaluate(() => {
        const panel =
          document.querySelector('.detail-panel') ?? document.querySelector('[role="dialog"]');
        const link = document.querySelector('.detail-grid dd a');
        return {
          panelOverflow: panel ? panel.scrollWidth - panel.clientWidth : null,
          linkWrap: link ? getComputedStyle(link).overflowWrap : null,
          pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(metrics.panelOverflow, '记录详情内部无横向溢出').toBe(0);
      expect(metrics.pageOverflow, '页面无横向滚动').toBe(0);
      expect(metrics.linkWrap, '长链接可任意折行').toBe('anywhere');
    } finally {
      teardown(booted);
    }
  });

  test('极端数据量：30 个标注 + 512 字标题/5000 字短评均不破版面', async ({ page }) => {
    const booted = await boot('movies');
    try {
      // 30 个标注（筛选 chips 会换行；管理对话框需要内部滚动）
      for (let index = 0; index < 30; index += 1) {
        const created = await fetch(`${booted.base}/api/marks`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: `M${index}`, color: '#6d28d9' }),
        });
        expect(created.ok, `标注 ${index} 创建成功`).toBe(true);
      }
      // 512 字标题 + 5000 字无断点短评
      const longTitle = 'T'.repeat(512);
      const created = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'movie',
          title: longTitle,
          comment: 'C'.repeat(5000),
          links: [{ platform: 'tmdb', providerId: 'extreme-1' }],
        }),
      });
      expect(created.ok, '极端字段媒体创建成功').toBe(true);

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await openMediaFilters(page);
      const pageOverflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await pageOverflow(), '30 chips 换行后无横向页面滚动').toBe(0);

      // 筛选 chips 容器纵向增长（换行），不是无限变宽
      const chipRows = await page.evaluate(() => {
        const row =
          document.querySelector('.mv-filter-marks') ??
          [...document.querySelectorAll('.mv-filters')].at(-1) ??
          null;
        return row
          ? { height: Math.round(row.getBoundingClientRect().height), width: row.clientWidth }
          : null;
      });
      expect(chipRows, '筛选区存在').not.toBeNull();
      expect(chipRows!.height, '30 个 chips 换行（高度 > 单行）').toBeGreaterThan(40);

      await closeMediaFilters(page);

      // 打开极端字段媒体的抽屉：短评 5000 字可折行、无横向溢出
      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
      const drawerMetrics = await page.evaluate(() => {
        const panel = document.querySelector('.mv-drawer');
        return { overflow: panel ? panel.scrollWidth - panel.clientWidth : null };
      });
      expect(drawerMetrics.overflow, '5000 字短评/512 字标题不横向溢出').toBe(0);

      // 管理标注：30 行必须可在对话框内部滚动到「关闭」按钮
      await page.keyboard.press('Escape');
      await expect(page.locator('.mv-drawer')).toBeHidden();
      await page.getByRole('button', { name: '管理标注' }).click();
      const dialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(dialog).toBeVisible();
      const closeButton = dialog.getByRole('button', { name: '关闭' });
      await closeButton.scrollIntoViewIfNeeded();
      await expect(closeButton, '30 行标注下关闭按钮可达').toBeVisible();
      expect(await pageOverflow(), '标注管理对话框无横向页面滚动').toBe(0);

      // 390x360 小视口 + 30 行：对话框不得越界，关闭/新建仍可滚动到
      await closeButton.click();
      await expect(dialog).toBeHidden();
      await page.setViewportSize({ width: 390, height: 360 });
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: '管理标注' }).click();
      const smallDialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(smallDialog).toBeVisible();
      const box = await smallDialog.boundingBox();
      expect(box, '对话框有可见区域').not.toBeNull();
      expect(box!.y, '对话框上边不越界').toBeGreaterThanOrEqual(-1);
      expect(box!.y + box!.height, '对话框下边不越界').toBeLessThanOrEqual(361);
      const closeInSmall = smallDialog.getByRole('button', { name: '关闭' });
      await closeInSmall.scrollIntoViewIfNeeded();
      await expect(closeInSmall, '小视口下关闭按钮可达').toBeVisible();
    } finally {
      teardown(booted);
    }
  });
});
