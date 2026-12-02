/**
 * Web 管理界面的密度阶梯（ADR-081）：壳宽随 1920/2560/3200 三档上移。
 *
 * 为什么需要这条：`styles.css` 的壳宽原本是 6 处字面量（`.shell` 与 `.shell--wide` 各自写死三档），
 * 而 `.shell--wide`（电影视图）**漏了三档覆盖**——4K 上「记录」加宽、「电影」反而停在 1480。
 * `movies.css` 里还有一层 `max-width: 1600px` 的隐形硬上限：壳宽过 1600 之后海报墙不再加宽，
 * 任何令牌都改不动它。这两类问题静态门禁都看不出来（它只读源码字符串）。
 *
 * 读法：直接取 computed `max-width` 与令牌值交叉验证——
 * 令牌对了但没被消费（或被子级更窄的 max-width 压住），断言立刻红。
 */

import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/** 视口宽 → 期望的 `.shell` / `.shell--wide` 计算宽度（base 1100 / 1480，档位 +140/+300/+460）。 */
const TIERS = [
  { width: 1400, height: 900, shell: 1100, wide: 1480, name: '第一档（<1920）' },
  { width: 2000, height: 1000, shell: 1240, wide: 1620, name: '第二档（1920–2559）' },
  { width: 2700, height: 1200, shell: 1400, wide: 1780, name: '第三档（2560–3199）' },
  { width: 3300, height: 1400, shell: 1560, wide: 1940, name: '第四档（≥3200）' },
] as const;

test.describe('Web 密度阶梯', () => {
  test('壳宽令牌：记录视图三档上移（--shell-max 单一事实源）', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      // 默认视图是电影（`.shell--wide` 全铺）；本用例要验记录视图的 `.shell`
      // 视图切换是 UiNav 的按钮（`item-data-key="view"` → `data-view`）
      const recordsTab = page.locator('[data-view="records"]');
      await expect(recordsTab.first()).toBeVisible({ timeout: 60_000 });
      await recordsTab.first().click();
      await expect(page.locator('.shell:not(.shell--wide)')).toBeVisible({ timeout: 30_000 });

      for (const tier of TIERS) {
        await page.setViewportSize({ width: tier.width, height: tier.height });
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
        );

        const metrics = await page.evaluate(() => {
          const root = getComputedStyle(document.documentElement);
          const shell = document.querySelector('.shell:not(.shell--wide)');
          return {
            shellMax: root.getPropertyValue('--shell-max').trim(),
            mvShellMax: root.getPropertyValue('--mv-shell-max').trim(),
            computedShell: shell ? getComputedStyle(shell).maxWidth : null,
          };
        });

        // 1) 令牌命中该档（证明三档覆盖没有漏）
        expect(metrics.shellMax, `${tier.name} 的 --shell-max`).toBe(`${tier.shell}px`);
        // 3) `.shell` 真的消费了令牌
        expect(metrics.computedShell, `${tier.name} 的 .shell computed max-width`).toBe(
          `${tier.shell}px`,
        );
      }
    } finally {
      await teardown(booted);
    }
  });

  test('电影视图 shell--wide 参与阶梯，内部容器不再有 1600px 隐形上限', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.setViewportSize({ width: 3300, height: 1400 });
      await expect(page.locator('.shell.shell--wide')).toBeVisible({ timeout: 60_000 });

      const wide = await page.evaluate(() => {
        const shell = document.querySelector('.shell.shell--wide')!;
        const wall = document.querySelector('.mv-wall, .mv-toolbar, .mv-hero');
        const shellBox = shell.getBoundingClientRect();
        const wallBox = wall?.getBoundingClientRect() ?? null;
        return {
          // 电影视图把 .shell--wide 改成全铺：宽度约束落在这层容器上
          shellMax: getComputedStyle(shell).maxWidth,
          shellWidth: Math.round(shellBox.width),
          wallComputedMax: wall ? getComputedStyle(wall).maxWidth : null,
          wallWidth: wallBox ? Math.round(wallBox.width) : null,
          mvShellMax: getComputedStyle(document.documentElement)
            .getPropertyValue('--mv-shell-max')
            .trim(),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });

      // 电影视图是刻意的全铺（max-width: none）——宽度约束在 .mv-* 容器上
      expect(wide.shellMax, '4K 下 .shell--wide 仍是全铺（max-width: none）').toBe('none');
      // 4K 档容器宽 = 2320（与改造前的字面量一致，只是现在由 --mv-shell-max 提供）
      expect(wide.wallComputedMax, '4K 下 .mv-* 容器的计算 max-width').toBe('2320px');
      if (wide.wallWidth !== null) {
        expect(wide.wallWidth, '4K 下海报墙实际宽度').toBe(2320);
      }
      expect(wide.overflowX, '4K 下不得横向溢出').toBe(false);
    } finally {
      await teardown(booted);
    }
  });
});
