import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * WCAG 2.2 AA · 2.4.11 Focus Not Obscured（Minimum）：
 * 键盘焦点到达元素时，该元素不得被其他内容（吸顶栏、浮层、toast、sticky footer…）遮挡。
 *
 * 判法：取焦点元素中心点做 `elementFromPoint` 命中测试 —— 命中的必须是它自身或其子树；
 * 若命中别的元素（且不是它的祖先容器），说明被盖住。同时要求至少部分在视口内。
 */
/** Tab 后等过渡/滚动动画收敛：skip-link 等元素自带 transform 过渡，立即测会读到"视口外"。 */
async function tabSettled(page: import('@playwright/test').Page): Promise<void> {
  await page.keyboard.press('Tab');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const deadline = performance.now() + 300;
        const tick = () => {
          const running = document.getAnimations().filter((a) => a.playState === 'running');
          if (running.length === 0 || performance.now() > deadline) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
      }),
  );
}

test.describe('WCAG 2.4.11 焦点不被遮挡', () => {
  test('电影墙 / 抽屉 / 创建对话框：键盘焦点均不被遮挡', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      const auditFocus = () =>
        page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el === document.documentElement) {
            return { ok: true, reason: '文档边界' };
          }
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return { ok: false, reason: '尺寸为 0' };
          const visible = rect.bottom > 0 && rect.top < window.innerHeight;
          if (!visible) return { ok: false, reason: '完全在视口外' };
          const x = rect.left + rect.width / 2;
          const y = rect.top + Math.min(rect.height / 2, 12);
          const hit = document.elementFromPoint(
            Math.min(Math.max(x, 0), window.innerWidth - 1),
            Math.min(Math.max(y, 0), window.innerHeight - 1),
          );
          if (!hit) return { ok: true };
          const reachesFocused = el.contains(hit) || hit.contains(el);
          return {
            ok: reachesFocused,
            reason: reachesFocused
              ? ''
              : `被 <${hit.tagName.toLowerCase()} class="${(hit.className || '').toString().slice(0, 30)}"> 遮挡（焦点 ${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 12)}"）`,
          };
        });

      // 页面 Tab 轨迹（前 20 个可聚焦元素）
      const pageFailures: string[] = [];
      for (let index = 0; index < 20; index += 1) {
        await tabSettled(page);
        const result = await auditFocus();
        if (!result.ok) pageFailures.push(`${index + 1}: ${result.reason}`);
      }
      expect(pageFailures, '页面 Tab 轨迹无遮挡').toEqual([]);

      // 抽屉：焦点陷阱内 Tab
      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      const drawerFailures: string[] = [];
      for (let index = 0; index < 12; index += 1) {
        await tabSettled(page);
        const result = await auditFocus();
        if (!result.ok) drawerFailures.push(`${index + 1}: ${result.reason}`);
      }
      expect(drawerFailures, '抽屉内 Tab 轨迹无遮挡').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 创建对话框：Tab
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      await expect(page.getByRole('dialog', { name: '添加条目' })).toBeVisible();
      const dialogFailures: string[] = [];
      for (let index = 0; index < 14; index += 1) {
        await tabSettled(page);
        const result = await auditFocus();
        if (!result.ok) dialogFailures.push(`${index + 1}: ${result.reason}`);
      }
      expect(dialogFailures, '创建对话框内 Tab 轨迹无遮挡').toEqual([]);
    } finally {
      teardown(booted);
    }
  });

  test('记录视图：表格 Tab 轨迹与分页焦点不被遮挡', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const auditFocus = () =>
        page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el === document.documentElement) {
            return { ok: true, reason: '文档边界' };
          }
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return { ok: false, reason: '尺寸为 0' };
          const visible = rect.bottom > 0 && rect.top < window.innerHeight;
          if (!visible) return { ok: false, reason: '完全在视口外' };
          const x = rect.left + rect.width / 2;
          const y = rect.top + Math.min(rect.height / 2, 12);
          const hit = document.elementFromPoint(
            Math.min(Math.max(x, 0), window.innerWidth - 1),
            Math.min(Math.max(y, 0), window.innerHeight - 1),
          );
          if (!hit) return { ok: true };
          const reachesFocused = el.contains(hit) || hit.contains(el);
          return {
            ok: reachesFocused,
            reason: reachesFocused
              ? ''
              : `被 <${hit.tagName.toLowerCase()}> 遮挡（焦点 "${(el.textContent ?? '').trim().slice(0, 12)}"）`,
          };
        });

      const failures: string[] = [];
      for (let index = 0; index < 20; index += 1) {
        await tabSettled(page);
        const result = await auditFocus();
        if (!result.ok) failures.push(`${index + 1}: ${result.reason}`);
      }
      expect(failures, '记录视图 Tab 轨迹无遮挡').toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});
