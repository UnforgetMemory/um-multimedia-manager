/**
 * 抽屉容器查询（ADR-068）：抽屉内的布局跟随**抽屉宽度**，不是视口宽度。
 *
 * 背景：`.mv-season-row`（季编辑行）原有 6 列固定轨道，只有 `@media (max-width: 480px)` 才收成
 * 4 列 + 按钮独占一行。但这条规则的主战场是**抽屉**——抽屉最大 560px（内容盒 512px），
 * 在 1440px 视口下永远命中不到 480px 的视口断点：用户一直看到 6 列挤在 512px 里。
 *
 * 判据（不依赖实现细节）：在 1440px 视口下，抽屉内季行必须是 4 列紧凑布局；
 * 且行与抽屉都不得横向溢出。
 */
import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

const createTv = async (base: string, title: string): Promise<void> => {
  const response = await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      kind: 'tv',
      title,
      seasons: [
        { number: 1, title: '第一季', episodeCount: 8, status: 0 },
        { number: 2, title: '第二季', episodeCount: 6, status: 0 },
      ],
    }),
  });
  expect(response.status, `POST /api/media tv -> ${response.status}`).toBeLessThan(300);
};

test.describe('抽屉容器查询', () => {
  test('宽视口下抽屉内季行按容器宽度收成紧凑布局，且不横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await createTv(booted.base, '黑镜');
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      const row = drawer.locator('.mv-season-row').first();
      await expect(row).toBeVisible();

      const metrics = await drawer.evaluate((panel) => {
        const firstRow = panel.querySelector<HTMLElement>('.mv-season-row');
        if (!firstRow) return null;
        const style = getComputedStyle(firstRow);
        const tracks = style.gridTemplateColumns.split(/\s+/).filter(Boolean);
        // 容器查询比较的是**内容盒**（clientWidth 含内边距），所以这里要减掉左右 padding
        const panelStyle = getComputedStyle(panel);
        const contentWidth =
          panel.clientWidth -
          parseFloat(panelStyle.paddingLeft) -
          parseFloat(panelStyle.paddingRight);
        return {
          containerWidth: Math.round(contentWidth),
          trackCount: tracks.length,
          tracks,
          rowOverflow: firstRow.scrollWidth - firstRow.clientWidth,
          // 溢出定位：谁比行还宽（判据失败时能直接读出元凶，不用再加日志）
          children: [...firstRow.children].map((child) => {
            const element = child as HTMLElement;
            return {
              tag: element.tagName.toLowerCase(),
              cls: element.className.toString().slice(0, 24),
              w: Math.round(element.getBoundingClientRect().width),
              scroll: element.scrollWidth,
            };
          }),
          drawerOverflow: panel.scrollWidth - panel.clientWidth,
        };
      });
      expect(metrics, '抽屉内应能取到季行').not.toBeNull();
      // 抽屉在 1440 视口下是 560px 上限（≤ sm 断点内边距 20px → 内容盒 520px）
      expect(metrics!.containerWidth, '抽屉内容盒宽度应在容器查询阈值内').toBeLessThanOrEqual(540);
      expect(
        metrics!.trackCount,
        `1440px 视口下抽屉内季行应为 4 列紧凑布局（实测 ${metrics!.tracks.join(' ')}）`,
      ).toBe(4);
      expect(
        metrics!.rowOverflow,
        `季行不得横向溢出；子元素 ${JSON.stringify(metrics!.children)}`,
      ).toBeLessThanOrEqual(1);
      expect(metrics!.drawerOverflow, '抽屉不得横向溢出').toBeLessThanOrEqual(1);
    } finally {
      teardown(booted);
    }
  });

  test('窄视口（320px）全宽抽屉同样不横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.setViewportSize({ width: 320, height: 720 });
      await createTv(booted.base, '黑镜');
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await expect(drawer.locator('.mv-season-row').first()).toBeVisible();

      const pageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(pageOverflow, '页面不得横向溢出').toBeLessThanOrEqual(1);
      const drawerOverflow = await drawer.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );
      expect(drawerOverflow, '抽屉内部不得横向溢出').toBeLessThanOrEqual(1);
    } finally {
      teardown(booted);
    }
  });
});
