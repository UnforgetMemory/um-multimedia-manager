import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 加载骨架与真实内容**几何一致**（防 CLS 纵向跳位）。
 *
 * 实测缺陷：电影墙骨架卡 = 海报(2:3) + 两行占位条（14+12 + gap 8 = 42）⇒ 304px，
 * 真实卡片 = 海报 + `.meta`（title 19 / sub 15 / marks 18 + gap 3 = 58）⇒ 328px；
 * 内容到达时整墙长高 24px。修复后骨架 `.mv-skeleton-meta` 与 `.meta` 同构。
 *
 * 记录表的骨架行（37px）与数据行同高已在 web-ui-contracts 里钉住，这里只守电影墙。
 */
test.describe('加载态几何一致（CLS）', () => {
  test('电影墙：骨架卡与真实卡同高，内容替换不跳位', async ({ page }) => {
    const booted = await boot('movies');
    try {
      // 延迟电影数据，制造一段可见的骨架期
      await page.route('**/api/media**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 900));
        await route.continue().catch(() => {});
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });

      const skeletonWall = page.locator('.mv-skeleton-wall');
      await expect(skeletonWall, '骨架墙出现').toBeVisible({ timeout: 15_000 });
      await expect(skeletonWall).toHaveAttribute('role', 'status');
      await expect(skeletonWall).toHaveAttribute('aria-busy', 'true');
      const duringLoad = await page.evaluate(() => {
        const skeleton = document.querySelector('.mv-skeleton-card');
        const wall = document.querySelector('.mv-skeleton-wall');
        return {
          skeletonHeight: skeleton ? Math.round(skeleton.getBoundingClientRect().height) : null,
          cardsWhileLoading: wall?.querySelectorAll('.mv-card').length ?? null,
        };
      });
      expect(duringLoad.cardsWhileLoading, '骨架期不渲染真实卡片').toBe(0);
      expect(duringLoad.skeletonHeight, '骨架卡有高度').toBeGreaterThan(200);

      // 骨架期 hero 摘要显示占位符（不是 0）
      const skeletonHero = await page.locator('.mv-hero-stats b').allTextContents();
      expect(
        skeletonHero.every((text) => text === '—'),
        '骨架期 hero 不谎报 0',
      ).toBe(true);

      // 数据到达：真实卡片与骨架同高
      await expect(page.locator('.mv-wall .mv-card').first()).toBeVisible({ timeout: 15_000 });
      const realHeight = await page
        .locator('.mv-wall .mv-card')
        .first()
        .evaluate((card) => Math.round(card.getBoundingClientRect().height));
      expect(
        realHeight,
        `骨架卡高度 ${duringLoad.skeletonHeight} 应等于真实卡高度 ${realHeight}（否则加载完成会跳位）`,
      ).toBe(duringLoad.skeletonHeight);
    } finally {
      teardown(booted);
    }
  });
});
