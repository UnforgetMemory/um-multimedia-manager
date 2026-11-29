/**
 * Web 媒体详情深链接 e2e：打开详情写 hash、刷新恢复、关闭清理；
 * 非当前类型（剧集）通过详情接口自动切换类型 Tab。
 */
import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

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
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
};

test.describe('媒体详情深链接', () => {
  test('打开详情写入 hash、刷新恢复、关闭清理', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await expect.poll(() => page.url()).toContain('#media=');
      const openedUrl = page.url();

      await page.reload({ waitUntil: 'load' });
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      await expect(drawer.locator('h2')).toHaveText('星际穿越');
      expect(page.url()).toBe(openedUrl);

      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(drawer).toBeHidden();
      await expect.poll(() => page.url()).not.toContain('#media=');
    } finally {
      teardown(booted);
    }
  });

  test('非当前类型的深链接：自动切到剧集 Tab 并打开详情', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const tvId = await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [{ number: 1, episodeCount: 3 }],
      });
      await page.goto(`${booted.base}/#media=${encodeURIComponent(tvId)}`, { waitUntil: 'load' });
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      await expect(drawer.locator('h2')).toHaveText('黑镜');
      await expect(
        page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.tv-season-grid')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });

  test('季/集深链接：直接进入集墙并高亮目标集；季/返回同步 hash', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const tvId = await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            episodes: [
              { number: 1, title: '国歌', status: 2 },
              { number: 2, title: '一千五百万的价值', status: 0 },
            ],
          },
          {
            number: 2,
            title: '第二季',
            episodeCount: 1,
            episodes: [{ number: 1, title: '马上回来', status: 0 }],
          },
        ],
      });
      await page.goto(`${booted.base}/#media=${encodeURIComponent(tvId)}&season=1&episode=1`, {
        waitUntil: 'load',
      });
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      await expect(drawer.locator('.tv-episode-header')).toContainText('第二季');
      const episode = drawer.locator('[data-episode="1"]');
      await expect(episode).toHaveAttribute('data-deep-linked', 'true');
      await expect(episode).toContainText('马上回来');

      // 返回季墙：hash 去掉 season/episode
      await drawer.locator('[data-season-back]').click();
      await expect.poll(() => page.url()).not.toContain('season=');
      await expect(drawer.locator('[data-season-wall]')).toBeVisible();

      // 点击季：hash 写入 season；再返回清掉
      await drawer.locator('[data-season="1"]').click();
      await expect.poll(() => page.url()).toContain('season=0');
      await drawer.locator('[data-season-back]').click();
      await expect.poll(() => page.url()).not.toContain('season=');
    } finally {
      teardown(booted);
    }
  });

  test('浏览器后退/前进：关闭详情 → 季 → 详情逐层导航', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const tvId = await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [{ number: 1, title: '第一季', episodeCount: 2 }],
      });
      await page.goto(`${booted.base}/#media=${encodeURIComponent(tvId)}`, {
        waitUntil: 'load',
      });
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      // 从深链接进入后打开季（push history）
      await drawer.locator('[data-season="1"]').click();
      await expect.poll(() => page.url()).toContain('season=0');
      await expect(drawer.locator('[data-episode-header], .tv-episode-header')).toBeVisible();

      await page.goBack();
      await expect.poll(() => page.url()).not.toContain('season=');
      await expect(drawer.locator('[data-season-wall]')).toBeVisible();

      await page.goBack();
      await expect(drawer).toBeHidden();

      await page.goForward();
      await expect(drawer).toBeVisible({ timeout: 10_000 });
      await expect.poll(() => page.url()).toContain('#media=');
    } finally {
      teardown(booted);
    }
  });

  test('关闭详情：从季关闭整体回退，不残留可重开的详情层级', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const tvId = await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [{ number: 1, title: '第一季', episodeCount: 2 }],
      });
      await page.goto(booted.base, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      // 通过卡片打开（应用内 push，depth=1），再进季（depth=2）
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await expect.poll(() => page.url()).toContain(`#media=${encodeURIComponent(tvId)}`);
      await drawer.locator('[data-season="1"]').click();
      await expect.poll(() => page.url()).toContain('season=0');
      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(drawer).toBeHidden({ timeout: 10_000 });
      await expect.poll(() => page.url()).not.toContain('#media=');
    } finally {
      teardown(booted);
    }
  });
});
