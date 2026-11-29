import { test, expect } from '@playwright/test';
import { boot, openMediaFilters, teardown } from './ui-probe-helpers';

/**
 * 搜索竞态：连打时**旧请求的慢响应不得覆盖新结果**。
 *
 * 实现里用 `loadSeq` 守卫（响应回来时 seq 已变化就丢弃）。使用场景很真实：
 * 用户先搜 A（请求慢），立刻改搜 B（请求快）——若没有守卫，A 的迟到响应会把页面
 * 从 B 的结果翻回 A 的结果（甚至把「有结果」翻成「空态」）。
 */
test.describe('搜索竞态', () => {
  test('慢的旧查询不得覆盖新查询结果', async ({ page }) => {
    const booted = await boot('movies');
    try {
      // 「不存在」的查询故意延迟 1200ms；「星际」立即返回。
      // 旧查询由**测试放行**（固定 1200ms 在重负载下可能不够，会被测成「根本没迟到」）
      let releaseSlow: (() => void) | undefined;
      const slowGate = new Promise<void>((resolve) => {
        releaseSlow = resolve;
      });
      await page.route('**/api/media**', async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('q') === '不存在') {
          await slowGate;
        }
        await route.continue();
      });

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await openMediaFilters(page);
      const search = page.locator('.mv-filter-dialog input[type="search"]');
      await search.fill('不存在');
      // 等待 debounce(250ms) 触发慢请求，但不等它返回
      await page.waitForTimeout(450);
      // 请求在途：已有行保留，但墙必须声明 aria-busy（不只首屏骨架）
      await expect(page.locator('.mv-wall')).toHaveAttribute('aria-busy', 'true');
      await search.fill('星际');
      // 立即的查询返回 1 张（星际穿越）；再等慢请求迟到（若守卫失效会翻成空态/旧结果）
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 5_000 });
      await expect(page.locator('.mv-wall')).not.toHaveAttribute('aria-busy', 'true');
      // 放行旧查询：它的响应此刻才迟到，守卫必须把它丢弃
      releaseSlow!();
      await expect(page.locator('.mv-wall .mv-card'), '迟到响应被丢弃，仍是新查询结果').toHaveCount(
        1,
        { timeout: 10_000 },
      );
      await expect(page.getByText('没有匹配的条目'), '不得翻回空态').toHaveCount(0);
    } finally {
      teardown(booted);
    }
  });

  test('记录镜像：慢的旧搜索不得覆盖新搜索（换库/筛选同理）', async ({ page }) => {
    const booted = await boot('records');
    try {
      // q=1292052 只命中 1 条（慢）；q=movie 命中全部 3 条（快）。
      let releaseSlowRecords: (() => void) | undefined;
      const slowRecordsGate = new Promise<void>((resolve) => {
        releaseSlowRecords = resolve;
      });
      await page.route('**/api/records**', async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('q') === '1292052') {
          await slowRecordsGate;
        }
        await route.continue();
      });

      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const search = page.locator('.records .filters input[type="search"]');
      await search.fill('1292052');
      await page.waitForTimeout(450); // debounce(250ms) 已发出慢请求
      await search.fill('movie');
      await expect(page.locator('.records table tbody tr'), '新查询 3 条').toHaveCount(3, {
        timeout: 5_000,
      });
      // 放行旧搜索：响应此刻才迟到
      releaseSlowRecords!();
      await expect(page.locator('.records table tbody tr'), '迟到响应被丢弃').toHaveCount(3, {
        timeout: 10_000,
      });
      await expect(page.locator('.records .filters')).toContainText('3 条', { timeout: 5_000 });
    } finally {
      teardown(booted);
    }
  });

  test('记录镜像：换库时慢的旧库响应不得覆盖新库数据', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      // 首屏加载完成后再装慢速路由：douban_movie 慢（3 行）、neodb_movie 立即返回（2 行）
      await page.route('**/api/records**', async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('store') === 'douban_movie') {
          await new Promise((resolve) => setTimeout(resolve, 1200));
        }
        await route.continue();
      });

      const stores = page.locator('.stores');
      await stores.getByRole('button', { name: /neodb_movie/ }).click();
      await expect(page.locator('.records table tbody tr'), '先到 neodb 2 行').toHaveCount(2, {
        timeout: 5_000,
      });

      // 切回 douban（慢请求在途）→ 立刻再切回 neodb（快）——真正制造重叠
      await stores.getByRole('button', { name: /douban_movie/ }).click();
      await page.waitForTimeout(120); // 慢请求已发出但未返回
      await stores.getByRole('button', { name: /neodb_movie/ }).click();
      await expect(page.locator('.records table tbody tr'), '新库 2 行').toHaveCount(2, {
        timeout: 5_000,
      });
      await page.waitForTimeout(1500); // 等旧库慢请求迟到
      await expect(page.locator('.records table tbody tr'), '旧库响应被丢弃').toHaveCount(2);
      await expect(page.locator('.records .filters'), '计数按新库').toContainText('2 条', {
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });
});
