import { test, expect } from '@playwright/test';
import { applyUserTextSpacing, boot, measureTextClipping, teardown } from './ui-probe-helpers';

/**
 * WCAG 1.4.12（文本间距）与 1.4.4（200% 缩放）：注入用户级覆盖后，页面不得出现
 * 文本裁切或横向溢出。与业务用例拆开是为了让每个 spec 保持在尺寸门禁内。
 */
test.describe('WCAG 1.4.12 文本间距 / 1.4.4 缩放', () => {
  test('电影墙：用户注入文本间距与 200% 缩放后不裁切、不横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      const baseline = await measureTextClipping(page);
      expect(baseline.clipped, '基线下无裁切').toEqual([]);

      await applyUserTextSpacing(page);
      const spaced = await measureTextClipping(page);
      expect(spaced.overflow, '注入文本间距后无横向溢出').toBe(0);
      expect(spaced.clipped, '注入文本间距后无文本裁切').toEqual([]);

      // 浮层（Teleport 到 body，不在 main 内）：详情抽屉是文本最密的界面，
      // 必须单独量 1.4.12 裁切与浮层自身横向溢出。
      await page.locator('.mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
      await page.locator('.mv-drawer').getByRole('button', { name: '编辑' }).click();
      await expect(page.locator('#mv-title')).toBeVisible();
      const drawerEditZoom = await measureTextClipping(page);
      expect(drawerEditZoom.clipped, '200% 缩放下抽屉编辑态无文本裁切').toEqual([]);
      expect(drawerEditZoom.overlayOverflow, '200% 缩放下抽屉编辑态无横向溢出').toEqual([]);
      const drawerSpaced = await measureTextClipping(page);
      expect(drawerSpaced.clipped, '详情抽屉内无文本裁切').toEqual([]);
      expect(drawerSpaced.overlayOverflow, '详情抽屉无横向溢出').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 1.4.4：200% 缩放 ≈ 1280 CSS px 视口收窄到 640（间距覆盖仍在）
      await page.setViewportSize({ width: 640, height: 400 });
      await page.waitForTimeout(300);
      const zoomed = await measureTextClipping(page);
      expect(zoomed.overflow, '200% 缩放下无横向溢出').toBe(0);
      expect(zoomed.clipped, '200% 缩放下无文本裁切').toEqual([]);

      // 1.4.4 × 浮层：200% 缩放下，创建对话框与详情抽屉同样不得裁切/横向溢出
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const createZoom = page.getByRole('dialog', { name: '添加条目' });
      await expect(createZoom).toBeVisible({ timeout: 15_000 });
      await createZoom.getByRole('button', { name: '创建', exact: true }).click();
      await expect(createZoom.getByText('请填写标题')).toBeVisible();
      const createZoomMetrics = await measureTextClipping(page);
      expect(createZoomMetrics.clipped, '200% 缩放下创建对话框无文本裁切').toEqual([]);
      expect(createZoomMetrics.overlayOverflow, '200% 缩放下创建对话框无横向溢出').toEqual([]);
      await page.keyboard.press('Escape');
      await expect(createZoom).toBeHidden();

      await page.locator('.mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
      const drawerZoomMetrics = await measureTextClipping(page);
      expect(drawerZoomMetrics.clipped, '200% 缩放下抽屉无文本裁切').toEqual([]);
      expect(drawerZoomMetrics.overlayOverflow, '200% 缩放下抽屉无横向溢出').toEqual([]);
    } finally {
      teardown(booted);
    }
  });

  test('记录镜像：表格在用户注入文本间距后不裁切、不横向溢出', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3);

      await applyUserTextSpacing(page);
      const spaced = await measureTextClipping(page);
      expect(spaced.overflow, '表格注入间距后无横向溢出').toBe(0);
      expect(spaced.clipped, '表格注入间距后无文本裁切').toEqual([]);

      // 记录详情是 UiDialog（Teleport 到 body）：同样量裁切与横向溢出
      await page.locator('.records tbody tr').first().click();
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
      const dialogSpaced = await measureTextClipping(page);
      expect(dialogSpaced.clipped, '记录详情对话框内无文本裁切').toEqual([]);
      expect(dialogSpaced.overlayOverflow, '记录详情对话框无横向溢出').toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});
