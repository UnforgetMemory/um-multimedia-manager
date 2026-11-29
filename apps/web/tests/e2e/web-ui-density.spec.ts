import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 大屏密度矩阵（720p → 2160p）：
 * - 电影 hero 标题字号随 theme.css 固定档位 24 / 28 / 32 / 36；
 * - 海报墙内层宽度 1600 → 1840 / 2080 / 2320（1080p / 1440p / 4K）；
 * - gutter 36 → 48 / 56 / 64；
 * - 任意档位无页面横向溢出。
 *
 * 宽度以 `documentElement.clientWidth`（已扣滚动条）为基准计算，不写死减 15px。
 */

interface DensityStep {
  width: number;
  height: number;
  name: string;
  hero: number;
  gutter: number;
  maxWidth: number;
}

const STEPS: DensityStep[] = [
  { width: 1280, height: 720, name: '720p', hero: 24, gutter: 36, maxWidth: 1600 },
  { width: 1920, height: 1080, name: '1080p', hero: 28, gutter: 48, maxWidth: 1840 },
  { width: 2560, height: 1440, name: '1440p', hero: 32, gutter: 56, maxWidth: 2080 },
  { width: 3840, height: 2160, name: '2160p', hero: 36, gutter: 64, maxWidth: 2320 },
];

test.describe('web 大屏密度矩阵', () => {
  test('电影墙：hero 字号 / 内容宽度 / gutter 四档递增且无横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card').first()).toBeVisible({ timeout: 20_000 });

      for (const step of STEPS) {
        await page.setViewportSize({ width: step.width, height: step.height });
        await page.waitForTimeout(350);
        const m = await page.evaluate(() => {
          const hero = document.querySelector<HTMLElement>('.mv-hero h2');
          const wall = document.querySelector<HTMLElement>('.mv-wall');
          return {
            clientWidth: document.documentElement.clientWidth,
            heroSize: hero ? Number.parseFloat(getComputedStyle(hero).fontSize) : 0,
            wallWidth: wall ? Math.round(wall.getBoundingClientRect().width) : 0,
            // 自定义属性保留 clamp() 文本，必须读已解析的 padding 才是实际 gutter。
            gutter: wall ? Number.parseFloat(getComputedStyle(wall).paddingLeft) : 0,
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });

        expect(m.overflowX, `${step.name} 不应横向溢出`).toBe(false);
        expect(m.heroSize, `${step.name} hero 标题字号`).toBe(step.hero);
        expect(m.gutter, `${step.name} gutter`).toBe(step.gutter);

        const expected = Math.min(m.clientWidth, step.maxWidth);
        expect(m.wallWidth, `${step.name} 海报墙宽度`).toBeGreaterThanOrEqual(expected - 2);
        expect(m.wallWidth, `${step.name} 海报墙宽度`).toBeLessThanOrEqual(expected + 2);
      }
    } finally {
      teardown(booted);
    }
  });
});
