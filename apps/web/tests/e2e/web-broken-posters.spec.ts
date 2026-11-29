/**
 * 坏海报兜底 e2e：海报 URL 失效时必须回落到文字/占位，不出现浏览器破损图标。
 *
 * 背景：`PosterCard` 早有 `posterFailed` 兜底，但 TV 季/特别篇/分集海报与详情大海报
 * 一直没有 `@error` 处理——海报 404 时用户看到的是浏览器的破图图标（无文案、无类型提示）。
 */
import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

const BAD_POSTER = 'http://127.0.0.1:1/definitely-missing-poster.jpg';

const createMedia = async (
  base: string,
  kind: string,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<string> => {
  const response = await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, title, ...extra }),
  });
  expect(response.status, `POST /api/media ${kind} -> ${response.status}`).toBeLessThan(300);
  return ((await response.json()) as { media: { id: string } }).media.id;
};

/** 统计容器里仍存在的「可见但加载失败」的 img（naturalWidth === 0 且未隐藏）。 */
async function brokenImages(locator: import('@playwright/test').Locator): Promise<number> {
  return locator.evaluate(
    (root) =>
      Array.from(root.querySelectorAll('img')).filter(
        (img) => img.complete && img.naturalWidth === 0 && img.offsetParent !== null,
      ).length,
  );
}

test.describe('坏海报兜底', () => {
  test('卡片海报失败：回落类型图标 + 标题（不显示破图）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'movie', '坏图电影', { posterUrl: BAD_POSTER });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      const card = page.locator('.mv-card', { hasText: '坏图电影' });
      await expect(card).toBeVisible();
      // 破图消失 → 回落
      await expect(card.locator('.fallback'), '回落到占位').toBeVisible({ timeout: 15_000 });
      await expect(card.locator('img')).toHaveCount(0);
      expect(await brokenImages(page.locator('.mv-wall')), '墙上不应有破图').toBe(0);
    } finally {
      teardown(booted);
    }
  });

  test('TV 季/分集海报失败：季卡与集卡都回落占位', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '坏图剧集', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            posterUrl: BAD_POSTER,
            episodes: [
              { number: 1, title: '第一集', posterUrl: BAD_POSTER, status: 0 },
              { number: 2, status: 0 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '坏图剧集' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();

      // 季卡：海报失败 → tv-season-fallback
      const seasonCard = drawer.locator('[data-season="1"]');
      await expect(seasonCard.locator('.tv-season-fallback')).toBeVisible({ timeout: 15_000 });
      await expect(seasonCard.locator('img')).toHaveCount(0);

      // 进入季 → 集卡同样回落
      await seasonCard.click();
      const episode = drawer.locator('[data-episode="1"]');
      await expect(episode).toBeVisible();
      await expect(episode.locator('.tv-episode-fallback')).toBeVisible({ timeout: 15_000 });
      expect(await brokenImages(drawer), '抽屉内不应有破图').toBe(0);
    } finally {
      teardown(booted);
    }
  });

  test('详情大海报失败：回落占位且仍可编辑保存', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'movie', '大图损坏', { posterUrl: BAD_POSTER });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.locator('.mv-card', { hasText: '大图损坏' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      const bigPoster = drawer.locator('.big-poster');
      await expect(bigPoster.locator('.fallback')).toBeVisible({ timeout: 15_000 });
      await expect(bigPoster.locator('img')).toHaveCount(0);
      // 兜底不应影响其它功能
      await expect(drawer.getByRole('button', { name: '编辑' })).toBeVisible();
    } finally {
      teardown(booted);
    }
  });
});
