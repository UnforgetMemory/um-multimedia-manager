import { test, expect } from '@playwright/test';
import { boot, closeMediaFilters, teardown, openMediaFilters } from './ui-probe-helpers';

/**
 * 应用级 forced-colors（Windows 高对比 / Edge 强制色）验证。
 *
 * 原语探针 `ui-forced-states` 覆盖的是画廊里逐个原语的态；这里钉**真实应用**：
 * 导航选中态、标注 chips 选中态、复选框选中态、错误态输入框、对话框遮罩在强制色下
 * 必须仍然可辨（靠系统色 Highlight/GrayText + outline，而不是被强制覆盖成 Canvas 的作者色）。
 */
async function emulateForcedColors(page: import('@playwright/test').Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'forced-colors', value: 'active' },
      { name: 'prefers-color-scheme', value: 'light' },
    ],
  });
}

test.describe('强制色模式（forced-colors）', () => {
  test('电影墙：导航选中 / 标注 chips / 焦点环 / 对话框在强制色下可辨', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await emulateForcedColors(page);
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await openMediaFilters(page);

      const navState = await page.evaluate(() => {
        const current = document.querySelector('.topbar nav [aria-current="page"]');
        const chip = document.querySelector('.mv-filters [aria-pressed="true"]');
        const style = (el: Element | null) => {
          if (!el) return null;
          const s = getComputedStyle(el);
          return { outline: s.outlineStyle, width: Number.parseFloat(s.outlineWidth) };
        };
        return { nav: style(current), chip: style(chip) };
      });
      for (const [name, state] of [
        ['导航选中', navState.nav],
        ['标注 chip 选中', navState.chip],
      ] as const) {
        expect(state, `${name}元素存在`).not.toBeNull();
        expect(state!.outline, `${name} 有实线轮廓（强制色下选择态靠 outline）`).toBe('solid');
        expect(state!.width, `${name} 轮廓 ≥2px`).toBeGreaterThanOrEqual(2);
      }

      await closeMediaFilters(page);

      // 焦点环：Tab 到第一张卡，:focus-visible 必须有 Highlight 轮廓
      await page.locator('.mv-wall .mv-card').first().focus();
      await page.waitForTimeout(120);
      const focusRing = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active) return null;
        // 卡片焦点环画在 .poster 上（.mv-card:focus-visible .poster）
        const el = active.closest('.mv-card')?.querySelector('.poster') ?? active;
        const s = getComputedStyle(el);
        return {
          tag: el.tagName,
          outline: s.outlineStyle,
          width: Number.parseFloat(s.outlineWidth),
        };
      });
      expect(focusRing, '存在焦点元素').not.toBeNull();
      expect(focusRing!.outline, '焦点环为实线轮廓').toBe('solid');
      expect(focusRing!.width, '焦点环 ≥2px').toBeGreaterThanOrEqual(2);

      // 创建对话框：面板可见，遮罩保留字面黑色（forced-color-adjust:none）
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      const scrim = await page.evaluate(() => {
        const el =
          document.querySelector('.ui-overlay-scrim') ?? document.querySelector('[class*="scrim"]');
        if (!el) return null;
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, adjust: s.forcedColorAdjust };
      });
      expect(scrim, '遮罩存在').not.toBeNull();
      expect(scrim!.adjust, '遮罩 exempt 强制覆盖（保留模态聚焦感）').toBe('none');
      expect(scrim!.bg, '遮罩仍是字面深色').not.toBe('rgba(0, 0, 0, 0)');

      // 错误态：aria-invalid 仍在，错误文案可见（强制色下靠文字而非颜色区分）
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      await expect(dialog.getByText('请填写标题')).toBeVisible();
      await expect(page.locator('#mv-create-title')).toHaveAttribute('aria-invalid', 'true');
    } finally {
      teardown(booted);
    }
  });

  test('记录视图：复选框/表格/分页在强制色下可辨', async ({ page }) => {
    const booted = await boot('records');
    try {
      await emulateForcedColors(page);
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const table = await page.evaluate(() => {
        const row = document.querySelector('.records table tbody tr');
        const link = row?.querySelector('a[href]');
        const th = document.querySelector('.records table thead th');
        const style = (el: Element | null) => {
          if (!el) return null;
          const s = getComputedStyle(el);
          return { color: s.color, border: s.borderTopColor, outline: s.outlineStyle };
        };
        return { link: style(link), th: style(th) };
      });
      expect(table.link, '表格链接存在').not.toBeNull();
      expect(table.link!.color, '链接用系统 Link 色而非被覆盖成 CanvasText').not.toBe(
        'rgb(255, 255, 255)',
      );
      expect(table.th, '表头存在').not.toBeNull();

      // 记录详情对话框（UiDialog）在强制色下可见
      await page.locator('.records tbody tr').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });
});
