import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 首帧主题（防深色用户闪白）：`index.html` 里的内联脚本必须在**应用 JS 之前**把
 * `documentElement.dataset.theme` 落好 —— 模块脚本要等下载/解析，首帧来不及。
 *
 * 测法：阻断应用打包后的 JS（行内脚本不受影响），只靠 CSS + 内联脚本渲染；
 * 这时 dataset 仍必须是用户存的主题，否则深色用户会先看到一帧白底（FOUC）。
 */
async function bootWithoutAppJs(page: import('@playwright/test').Page): Promise<void> {
  await page.route('**/assets/*.js', (route) => route.abort());
}

test.describe('首帧主题', () => {
  test('深色偏好：应用 JS 未执行时也已落 dark（不闪白）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.addInitScript(() => localStorage.setItem('umm:web-theme', 'dark'));
      await bootWithoutAppJs(page);
      await page.goto(booted.base, { waitUntil: 'domcontentloaded' });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
        .toBe('dark');
      // 原生滚动条/表单控件也跟着走（不等 CSS 令牌）
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme))
        .toBe('dark');
      // 应用 JS 被阻断 ⇒ 页面不会挂载；dataset 只能来自内联首帧脚本
      await expect(page.locator('#app')).toBeEmpty();
    } finally {
      teardown(booted);
    }
  });

  test('亮色偏好与默认：首帧落 light（不会误闪深色）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.addInitScript(() => localStorage.setItem('umm:web-theme', 'light'));
      await bootWithoutAppJs(page);
      await page.goto(booted.base, { waitUntil: 'domcontentloaded' });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
        .toBe('light');
    } finally {
      teardown(booted);
    }
  });
});

test.describe('首帧语言标记', () => {
  test('存了 en：应用 JS 未执行时 html lang 已是 en', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.addInitScript(() => {
        localStorage.setItem('umm:web-locale', 'en');
        localStorage.setItem('umm:web-theme', 'light');
      });
      await bootWithoutAppJs(page);
      await page.goto(booted.base, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('en');
    } finally {
      teardown(booted);
    }
  });

  test('无存储时按浏览器语言检测（zh-TW）', async ({ browser }) => {
    const booted = await boot('movies');
    const context = await browser.newContext({ locale: 'zh-TW' });
    const localized = await context.newPage();
    try {
      await localized.route('**/assets/*.js', (route) => route.abort());
      await localized.goto(booted.base, { waitUntil: 'domcontentloaded' });
      await expect
        .poll(() => localized.evaluate(() => document.documentElement.lang))
        .toBe('zh-TW');
    } finally {
      await context.close();
      teardown(booted);
    }
  });
});

test.describe('首帧标题', () => {
  test('存储语言/视图决定首帧 document.title（不留中文默认标题）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await bootWithoutAppJs(page);
      // 英文 + 记录视图
      await page.addInitScript(() => {
        localStorage.setItem('umm:web-locale', 'en');
        localStorage.setItem('umm:web-theme', 'light');
        localStorage.setItem('umm:web-view', 'records');
      });
      await page.goto(booted.base, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => page.title()).toBe('Records Mirror · UMM Local Library');

      // 中文 + 电影视图（默认）
      await page.addInitScript(() => {
        localStorage.setItem('umm:web-locale', 'zh-CN');
        localStorage.setItem('umm:web-view', 'movies');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect.poll(() => page.title()).toBe('我的媒体库 · UMM 本地库');
    } finally {
      teardown(booted);
    }
  });
});
