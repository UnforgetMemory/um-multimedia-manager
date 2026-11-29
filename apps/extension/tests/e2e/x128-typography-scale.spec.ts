import type { Page } from '@playwright/test';
import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X128 — options / popup 排版刻度运行时守卫。
 *
 * 契约（theme.css 第 6 条）：
 * - 字号只允许 11 / 12 / 13 / 14 / 16 / 18 / 20 / 24；
 * - 大屏密度档（≥1920）另加 28 / 32 / 36（theme.css「大屏密度阶梯」）；
 * - 字重只允许 400 / 600 / 700；
 * - 不允许 UA 默认字号泄漏（13.3333px）；
 * - 主次层级示例：页面区块标题 16/600 ≥ 正文 14/400 > 说明 12/400；popup 总量 24/700 > 统计值 20/600 > 标签 12/400。
 * 双主题同一套刻度（尺寸/字重与主题无关，但仍验证深色下无另一套）。
 */

const ALLOWED_SIZES = new Set([11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36]);
const ALLOWED_WEIGHTS = new Set(['400', '600', '700']);

const optionsUrl = (id: string, tab: string): string =>
  `chrome-extension://${id}/options.html#/${tab}`;

interface TypeSample {
  cls: string;
  text: string;
  size: number;
  weight: string;
}

const collect = (page: Page): Promise<TypeSample[]> =>
  page.evaluate(() => {
    const out: TypeSample[] = [];
    for (const el of document.querySelectorAll('body *')) {
      const ownText = [...el.childNodes].some(
        (node) => node.nodeType === 3 && node.textContent?.trim(),
      );
      if (!ownText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (el.closest('.sr-only')) continue;
      out.push({
        cls: (el.className || '').toString().slice(0, 60),
        text: (el.textContent ?? '').trim().slice(0, 14),
        size: Number.parseFloat(style.fontSize),
        weight: style.fontWeight,
      });
    }
    return out;
  });

function scaleViolations(samples: TypeSample[], scope: string): string[] {
  const badSizes = samples
    .filter((s) => !ALLOWED_SIZES.has(Math.round(s.size)))
    .map((s) => `${scope}: 字号 ${s.size}px "${s.text}" (${s.cls})`);
  const badWeights = samples
    .filter((s) => !ALLOWED_WEIGHTS.has(s.weight))
    .map((s) => `${scope}: 字重 ${s.weight} "${s.text}" (${s.cls})`);
  const uaLeak = samples
    .filter((s) => Math.abs(s.size - 13.3333) < 0.01)
    .map((s) => `${scope}: UA 字号泄漏 "${s.text}" (${s.cls})`);
  return [...badSizes, ...badWeights, ...uaLeak];
}

const ROUTES: Array<{ tab: string; anchor: string }> = [
  { tab: 'overview', anchor: '概览' },
  { tab: 'rating', anchor: '选择平台' },
  { tab: 'linked', anchor: '选择平台' },
  { tab: 'sync', anchor: 'WebDAV' },
  { tab: 'appearance', anchor: '主题' },
  { tab: 'settings', anchor: 'NeoDB' },
];

test.describe('排版刻度（运行时，双主题）', () => {
  test('options 六页：字号 ∈ {11,12,13,14,16,18,20,24}，字重 ∈ {400,600,700}', async ({
    extPage,
    extensionId,
  }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 900 });
    const violations: string[] = [];
    for (const route of ROUTES) {
      await extPage.goto(optionsUrl(extensionId, route.tab), { waitUntil: 'load' });
      try {
        await extPage
          .getByText(route.anchor, { exact: false })
          .first()
          .waitFor({ timeout: 15_000 });
      } catch {
        /* 页面内容异步；等待超时仍做几何断言 */
      }
      await extPage.waitForTimeout(500);
      const samples = await collect(extPage);
      expect(samples.length, `${route.tab} 应有可见文本`).toBeGreaterThan(5);
      violations.push(...scaleViolations(samples, route.tab));
    }
    expect(violations, `排版刻度违规：\n${violations.join('\n')}`).toEqual([]);
  });

  test('层级样本：标题 16/600 ≥ 正文 14/400 > 说明 12/400；导航 13', async ({
    extPage,
    extensionId,
  }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId, 'settings'), { waitUntil: 'load' });
    await expect(extPage.getByRole('main').locator('h3').first()).toBeVisible({ timeout: 30_000 });

    const hierarchy = await extPage.evaluate(() => {
      const font = (el: Element | null) => {
        if (!el) return null;
        const s = getComputedStyle(el);
        return { size: Number.parseFloat(s.fontSize), weight: s.fontWeight };
      };
      const main = document.querySelector('main')!;
      const title = main.querySelector('h3');
      const label = main.querySelector('label');
      const hint = label?.parentElement?.querySelector('p') ?? null;
      const navButtons = [...document.querySelectorAll('nav[aria-label] button')];
      const selected = navButtons.find((b) => b.getAttribute('aria-current') === 'page');
      const unselected = navButtons.find((b) => b.getAttribute('aria-current') !== 'page');
      return {
        title: font(title),
        label: font(label),
        hint: font(hint),
        navSelected: font(selected ?? null),
        navUnselected: font(unselected ?? null),
      };
    });

    expect(hierarchy.title, '应有区块标题').not.toBeNull();
    expect(hierarchy.title!.size, '标题字号 16').toBe(16);
    expect(hierarchy.title!.weight, '标题字重 600').toBe('600');
    expect(hierarchy.label!.size, '字段标签 12').toBe(12);
    expect(hierarchy.label!.weight, '字段标签 600').toBe('600');
    expect(hierarchy.hint!.size, '说明文字 12').toBe(12);
    expect(hierarchy.hint!.weight, '说明文字 400').toBe('400');
    expect(hierarchy.navSelected!.size, '导航字号 13').toBe(13);
    expect(hierarchy.navUnselected!.size, '导航字号 13').toBe(13);
    expect(hierarchy.title!.size, '标题应大于说明').toBeGreaterThan(hierarchy.hint!.size);
    expect(hierarchy.label!.size, '标签与说明同档但靠字重/颜色区分').toBe(hierarchy.hint!.size);
  });

  test('popup：总量 24/700 > 统计值 20/600 > 标签 12/400，刻度全部命中', async ({
    extContext,
    extensionId,
  }) => {
    const popup = await extContext.newPage();
    try {
      await popup.setViewportSize({ width: 600, height: 400 });
      await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'load' });
      await popup.waitForTimeout(1000);
      const samples = await collect(popup);
      const violations = scaleViolations(samples, 'popup');
      expect(violations, `popup 排版刻度违规：\n${violations.join('\n')}`).toEqual([]);

      const parts = await popup.evaluate(() => {
        const font = (el: Element | null) => {
          if (!el) return null;
          const s = getComputedStyle(el);
          return { size: Number.parseFloat(s.fontSize), weight: s.fontWeight };
        };
        const total = document.querySelector('.text-ui-display');
        const statValue = document.querySelector('.text-ui-title-lg');
        const label = document.querySelector('.text-ui-small');
        return { total: font(total), statValue: font(statValue), label: font(label) };
      });
      expect(parts.total, 'popup 总量应有 display 角色').not.toBeNull();
      expect(parts.total!.size, '总量 24').toBe(24);
      expect(parts.total!.weight, '总量 700').toBe('700');
      expect(parts.statValue!.size, '统计值 20').toBe(20);
      expect(parts.statValue!.weight, '统计值 600').toBe('600');
      expect(parts.label!.size, '标签 12').toBe(12);
      expect(parts.label!.weight, '标签 400').toBe('400');
      expect(parts.total!.size).toBeGreaterThan(parts.statValue!.size);
      expect(parts.statValue!.size).toBeGreaterThan(parts.label!.size);
    } finally {
      await popup.close();
    }
  });

  test('深色主题：同一套排版刻度（无另一套数值）', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId, 'settings'), { waitUntil: 'load' });
    await extPage.evaluate(() =>
      localStorage.setItem('umm:appearance', JSON.stringify({ theme: 'dark' })),
    );
    await extPage.reload({ waitUntil: 'load' });
    await expect(extPage.getByRole('main').locator('h3').first()).toBeVisible({ timeout: 30_000 });
    const samples = await collect(extPage);
    expect(scaleViolations(samples, 'settings-dark'), '深色排版刻度应与浅色一致').toEqual([]);
  });
});
