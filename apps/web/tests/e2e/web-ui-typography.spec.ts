import { test, expect } from '@playwright/test';
import { boot, teardown, closeMediaFilters, openMediaFilters } from './ui-probe-helpers';

/**
 * 排版刻度守卫：所有**可见文本**的字号/字重必须落在设计刻度内。
 *
 * 动机（实测缺陷）：`UiInput` 的清空按钮最初只写了 `[font-family:inherit]` 没写字号，
 * 于是继承了 Chromium 给表单控件的 UA 默认 **13.3333px** —— 比相邻的 14px 正文略小，
 * 肉眼几乎看不出，但量出来就是"刻度外"的一档。这类 UA 泄漏会随每个新控件悄悄扩散，
 * 因此把刻度写成断言。
 *
 * 刻度（主题契约第 6 条，写进 `theme.css` 头注）：
 *   文本 11 / 12 / 13 / 14 / 16 / 18 / 20 / 24 / 26 / 48
 *   大屏密度档（≥1920）另加 28 / 32 / 36（theme.css「大屏密度阶梯」）
 *   图标字形 15 / 17（评分星，形状尺寸而非正文）
 *   字重 400 / 600 / 700
 */
const ALLOWED_SIZES = new Set([
  '11px',
  '12px',
  '13px',
  '14px',
  '15px',
  '16px',
  '17px',
  '18px',
  '20px',
  '24px',
  '26px',
  '28px',
  '32px',
  '36px',
  '48px',
]);
const ALLOWED_WEIGHTS = new Set(['400', '600', '700']);

interface FontSample {
  tag: string;
  cls: string;
  text: string;
  size: string;
  weight: string;
}

async function collectFonts(page: import('@playwright/test').Page): Promise<FontSample[]> {
  return page.evaluate(() => {
    const out: FontSample[] = [];
    for (const el of document.querySelectorAll('body *')) {
      const ownText = [...el.childNodes].some(
        (node) => node.nodeType === 3 && node.textContent?.trim(),
      );
      if (!ownText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (el.closest('.sr-only')) continue;
      out.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 40),
        text: (el.textContent ?? '').trim().slice(0, 16),
        size: style.fontSize,
        weight: style.fontWeight,
      });
    }
    return out;
  });
}

function assertScale(samples: FontSample[], scope: string): void {
  const offSize = samples.filter((sample) => !ALLOWED_SIZES.has(sample.size));
  expect(
    offSize.map((sample) => `${scope} ${sample.tag}.${sample.cls} "${sample.text}" ${sample.size}`),
    `${scope} 出现刻度外字号`,
  ).toEqual([]);
  const offWeight = samples.filter((sample) => !ALLOWED_WEIGHTS.has(sample.weight));
  expect(
    offWeight.map((sample) => `${scope} ${sample.tag}.${sample.cls} ${sample.weight}`),
    `${scope} 出现刻度外字重`,
  ).toEqual([]);
  const uaLeak = samples.filter((sample) => sample.size === '13.3333px');
  expect(uaLeak, `${scope} 存在 UA 默认字号泄漏`).toEqual([]);
}

test.describe('排版刻度', () => {
  test('电影面（墙/抽屉/编辑/对话框）字号与字重都在刻度内', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      // 1) 电影墙 + 搜索/筛选 Modal（搜索框填值 → UiInput 清空按钮出现，必须也在刻度内）
      await openMediaFilters(page);
      const filterSearch = page.locator('.mv-filter-dialog input').first();
      await filterSearch.fill('星际');
      await page.waitForTimeout(500);
      assertScale(await collectFonts(page), 'movie-filter-modal');
      await filterSearch.fill('');
      await page.waitForTimeout(400);
      await closeMediaFilters(page);

      // 2) 详情抽屉（查看 + 编辑两态）
      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      assertScale(await collectFonts(page), 'drawer-view');
      await page.locator('.mv-drawer').getByRole('button', { name: '编辑' }).click();
      await page.waitForTimeout(300);
      assertScale(await collectFonts(page), 'drawer-edit');
      await page.locator('.mv-drawer').getByRole('button', { name: '取消' }).click();
      const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
      if (await discard.isVisible().catch(() => false)) {
        await discard.getByRole('button', { name: '放弃修改' }).click();
      }
      await expect(page.locator('.mv-drawer')).toBeVisible();
      assertScale(await collectFonts(page), 'discard-dialog');
      await page.locator('.mv-drawer').getByRole('button', { name: '关闭' }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 3) 添加条目对话框
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      await expect(page.getByRole('dialog', { name: '添加条目' })).toBeVisible();
      assertScale(await collectFonts(page), 'create-dialog');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '添加条目' })).toBeHidden();
    } finally {
      teardown(booted);
    }
  });

  test('记录面（表格 + 详情对话框）字号与字重都在刻度内', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table')).toBeVisible({ timeout: 15_000 });
      assertScale(await collectFonts(page), 'records');
      await page.locator('.records tbody tr').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      assertScale(await collectFonts(page), 'record-dialog');
    } finally {
      teardown(booted);
    }
  });
});
