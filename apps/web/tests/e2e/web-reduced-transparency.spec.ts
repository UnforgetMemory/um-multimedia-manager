import { expect, test } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * ADR-117：系统「降低透明度」时顶栏必须回到不透明页面底并去掉模糊。
 * Chromium 118+ 支持该媒体特性；通过 CDP `Emulation.setEmulatedMedia` 打开，
 * 读 computed style 验证令牌真的被消费，而不是只在 CSS 里写了一条规则。
 */
test.describe('prefers-reduced-transparency', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'CDP emulation is Chromium-only');

  test('reduce：顶栏背景不透明、backdrop-filter 为 none', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      const topbar = page.locator('.topbar');
      await expect(topbar).toBeVisible();

      const before = await topbar.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          background: style.backgroundColor,
          backdrop: style.backdropFilter,
          token: style.getPropertyValue('--topbar-backdrop').trim(),
        };
      });
      expect(before.backdrop).not.toBe('none');
      expect(before.token).not.toBe('none');

      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
      });
      await page.reload({ waitUntil: 'networkidle' });

      const after = await page.locator('.topbar').evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          background: style.backgroundColor,
          backdrop: style.backdropFilter,
          token: style.getPropertyValue('--topbar-backdrop').trim(),
        };
      });
      expect(after.backdrop).toBe('none');
      expect(after.token).toBe('none');
      expect(after.background).not.toBe(before.background);
    } finally {
      await teardown(booted);
    }
  });
});
