import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 应用级 `prefers-reduced-motion: reduce`：过渡/动画必须被全局收敛（0.01ms 档）。
 *
 * 原语探针 ui-motion-prefs 只覆盖画廊里的原语；这里钉**真实应用**：
 * 卡片/按钮/抽屉面板的 transition 与 animation 都必须落到 ~0，且打开抽屉时没有
 * 仍在运行的动画（对前庭敏感用户，位移/缩放动画是最主要的不适来源）。
 */
async function emulateReducedMotion(page: import('@playwright/test').Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
}

test.describe('减弱动效（prefers-reduced-motion: reduce）应用级', () => {
  test('卡片/按钮/抽屉过渡收敛，打开抽屉无运行中动画', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await emulateReducedMotion(page);
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      const durations = await page.evaluate(() => {
        const seconds = (value: string) =>
          value
            .split(',')
            .map((part) => Number.parseFloat(part.trim()))
            .filter((value) => !Number.isNaN(value));
        const card = document.querySelector('.mv-wall .mv-card');
        const button =
          document.querySelector('.drawer-close, .topbar button') ??
          document.querySelector('.mv-toolbar button');
        const read = (el: Element | null) => {
          if (!el) return null;
          const style = getComputedStyle(el);
          return {
            transition: seconds(style.transitionDuration),
            animation: seconds(style.animationDuration),
          };
        };
        return {
          reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
          card: read(card),
          button: read(button),
          running: document.getAnimations().filter((a) => a.playState === 'running').length,
        };
      });
      expect(durations.reduce, '媒体特性生效').toBe(true);
      expect(durations.card, '卡片存在').not.toBeNull();
      // 0.01ms = 1e-05s；给解析/四舍五入留余量（≤ 1ms）
      for (const entry of [durations.card, durations.button]) {
        if (!entry) continue;
        for (const value of [...entry.transition, ...entry.animation]) {
          expect(value, '过渡/动画时长收敛到 ≤1ms').toBeLessThanOrEqual(0.001);
        }
      }
      expect(durations.running, '首屏无运行中动画').toBe(0);

      // 抽屉打开：面板过渡收敛且没有运行中的进出场动画
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(120); // 若仍有时长动画，120ms 后必然还在跑
      const panel = await page.evaluate(() => {
        const el =
          document.querySelector('.mv-drawer') ?? document.querySelector('[class*="drawer-panel"]');
        if (!el) return null;
        const style = getComputedStyle(el);
        const durations = style.transitionDuration
          .split(',')
          .map((part) => Number.parseFloat(part.trim()))
          .filter((value) => !Number.isNaN(value));
        return {
          durations,
          animationDuration: style.animationDuration,
          running: document.getAnimations().filter((a) => a.playState === 'running').length,
        };
      });
      expect(panel, '抽屉面板存在').not.toBeNull();
      for (const value of panel!.durations) {
        expect(value, '抽屉面板过渡 ≤1ms').toBeLessThanOrEqual(0.001);
      }
      expect(panel!.running, '抽屉打开后无运行中动画').toBe(0);
    } finally {
      teardown(booted);
    }
  });

  test('查看/编辑切换过渡在 reduce 下收敛（新过渡类实测）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await emulateReducedMotion(page);
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible({ timeout: 15_000 });

      // 把新过渡类挂到探针元素上读计算样式：reduce 下时长必须收敛（不依赖抓拍过渡帧）
      const converged = await page.evaluate(() => {
        const read = (cls: string) => {
          const el = document.createElement('div');
          el.className = cls;
          document.body.appendChild(el);
          const value = parseFloat(getComputedStyle(el).transitionDuration);
          el.remove();
          return value;
        };
        return {
          reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
          swap: read('mv-swap-enter-active'),
          fade: read('mv-fade-enter-active'),
          rows: read('mv-rows-enter-active'),
        };
      });
      expect(converged.reduce, '媒体特性生效').toBe(true);
      for (const [name, value] of Object.entries(converged)) {
        if (name === 'reduce') continue;
        expect(value as number, name + ' 过渡在 reduce 下 ≤0.001s').toBeLessThanOrEqual(0.001);
      }

      // 行为冒烟：切换仍完成且无持续运行中的动画
      await drawer.getByRole('button', { name: '编辑' }).click();
      await expect(page.locator('#mv-title')).toBeVisible({ timeout: 5_000 });
      await page.waitForTimeout(80);
      const running = await page.evaluate(
        () =>
          document.getAnimations().filter((animation) => animation.playState === 'running').length,
      );
      expect(running, 'reduce 下切换后无运行中动画').toBe(0);
    } finally {
      teardown(booted);
    }
  });
});
