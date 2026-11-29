import type { Page } from '@playwright/test';
import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X127 — 文本主次层级与交互可见性回归（options / popup，双主题）。
 *
 * 层级契约（由 --ui-ink / --ui-ink-soft / --ui-muted 三档承担）：
 * - 标题/数值 = ink；字段标签/导航未选中 = ink-soft；提示/说明/占位符 = muted；
 * - 两套主题都必须保持「主 > 次 > 弱」的明暗步距，且弱化文字仍 ≥4.5:1；
 * - 交互元素 hover 必须提升到 ink / surface-2（不能"看着不可点"）。
 */

const optionsUrl = (id: string, tab: string): string =>
  `chrome-extension://${id}/options.html#/${tab}`;

/** 读取当前主题的令牌并用浏览器归一成 rgb；再取若干真实元素的计算色。 */
const readHierarchy = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('span');
    const token = (name: string): string => {
      probe.style.color = `var(${name})`;
      probe.style.display = 'none';
      document.body.appendChild(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const root = document.querySelector('main') ?? document.body;
    const h3 = root.querySelector('h3');
    const label = root.querySelector('label');
    const hint = label?.parentElement?.querySelector('p') ?? null;
    const rgb = (color: string): number[] =>
      (color.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const luminance = (color: string): number => {
      const lin = rgb(color).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
    };
    const result = {
      theme: document.documentElement.dataset.theme ?? 'light',
      ink: token('--ui-ink'),
      inkSoft: token('--ui-ink-soft'),
      muted: token('--ui-muted'),
      surface2: (() => {
        probe.style.display = 'block';
        document.body.appendChild(probe);
        probe.style.backgroundColor = 'var(--ui-surface-2)';
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      })(),
      titleColor: h3 ? getComputedStyle(h3).color : null,
      labelColor: label ? getComputedStyle(label).color : null,
      hintColor: hint ? getComputedStyle(hint).color : null,
      lum: {
        ink: h3 ? 0 : 0,
        inkSoft: 0,
        muted: 0,
      },
    };
    result.lum = {
      ink: luminance(result.ink),
      inkSoft: luminance(result.inkSoft),
      muted: luminance(result.muted),
    };
    return result;
  });

test.describe('文本层级与交互可见性（双主题）', () => {
  test('浅色：标题/标签/提示三档色 + 明暗步距', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 800 });
    await extPage.goto(optionsUrl(extensionId, 'settings'), { waitUntil: 'load' });
    await expect(
      extPage.getByRole('button', { name: /保存 Token|Save Token/ }).first(),
    ).toBeVisible({ timeout: 30_000 });

    const h = await readHierarchy(extPage);
    expect(h.theme).toBe('light');
    expect(h.titleColor, '区块标题应使用 --ui-ink').toBe(h.ink);
    expect(h.labelColor, '字段标签应使用 --ui-ink-soft').toBe(h.inkSoft);
    expect(h.hintColor, '提示文字应使用 --ui-muted').toBe(h.muted);
    // 浅色：主文字更深（luminance 更小），三档必须有可感知步距
    expect(h.lum.ink, '浅色主文字应深于次级').toBeLessThan(h.lum.inkSoft);
    expect(h.lum.inkSoft, '浅色次级应深于弱化文字').toBeLessThan(h.lum.muted);
    expect(h.lum.muted - h.lum.inkSoft, '次/弱步距').toBeGreaterThan(0.04);
  });

  test('交互可见性：导航未选中 hover→ink；次按钮 hover→surface-2', async ({
    extPage,
    extensionId,
  }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 800 });
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.locator('nav[aria-label]')).toBeVisible({ timeout: 30_000 });

    const nav = extPage.locator('nav[aria-label]');
    const unselected = nav.getByRole('button').nth(1);
    const beforeNav = await unselected.evaluate((el) => getComputedStyle(el).color);
    const tokens = await extPage.evaluate(() => {
      const el = document.createElement('span');
      const token = (name: string, prop: 'color' | 'backgroundColor'): string => {
        el.style.display = 'block';
        document.body.appendChild(el);
        (el.style as unknown as Record<string, string>)[prop] = `var(${name})`;
        const value = getComputedStyle(el)[prop];
        el.remove();
        return value;
      };
      const result = {
        ink: token('--ui-ink', 'color'),
        inkSoft: token('--ui-ink-soft', 'color'),
        surface: token('--ui-surface', 'backgroundColor'),
        surface2: token('--ui-surface-2', 'backgroundColor'),
      };
      return result;
    });
    expect(beforeNav, '导航未选中应为 ink-soft').toBe(tokens.inkSoft);
    await unselected.hover();
    await extPage.waitForTimeout(250);
    const hoveredNav = await unselected.evaluate((el) => ({
      color: getComputedStyle(el).color,
      bg: getComputedStyle(el).backgroundColor,
    }));
    expect(hoveredNav.color, 'hover 后导航文字应提升到 ink').toBe(tokens.ink);
    expect(hoveredNav.bg, 'hover 后导航应有 surface-2 反馈').toBe(tokens.surface2);
    await extPage.mouse.move(2, 2);

    // 次按钮：默认 surface 底，hover 时变为 surface-2（可感知的可点反馈）
    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'load' });
    const secondary = extPage.getByRole('button', { name: /测试连接|Test Connection/ }).first();
    await expect(secondary).toBeVisible({ timeout: 30_000 });
    expect(await secondary.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      tokens.surface,
    );
    await secondary.hover();
    await extPage.waitForTimeout(250);
    expect(
      await secondary.evaluate((el) => getComputedStyle(el).backgroundColor),
      '次按钮 hover 应变为 surface-2',
    ).toBe(tokens.surface2);
  });

  test('深色：三档层级反转仍有序（ink 最亮 → muted 最暗）', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 1280, height: 800 });
    await extPage.goto(optionsUrl(extensionId, 'settings'), { waitUntil: 'load' });
    await extPage.evaluate(() =>
      localStorage.setItem('umm:appearance', JSON.stringify({ theme: 'dark' })),
    );
    await extPage.reload({ waitUntil: 'load' });
    await expect(
      extPage.getByRole('button', { name: /保存 Token|Save Token/ }).first(),
    ).toBeVisible({ timeout: 30_000 });

    const h = await readHierarchy(extPage);
    expect(h.theme).toBe('dark');
    expect(h.titleColor, '深色标题应使用 --ui-ink').toBe(h.ink);
    expect(h.labelColor, '深色字段标签应使用 --ui-ink-soft').toBe(h.inkSoft);
    expect(h.hintColor, '深色提示应使用 --ui-muted').toBe(h.muted);
    // 深色：主文字更亮（luminance 更大）
    expect(h.lum.ink, '深色主文字应亮于次级').toBeGreaterThan(h.lum.inkSoft);
    expect(h.lum.inkSoft, '深色次级应亮于弱化文字').toBeGreaterThan(h.lum.muted);
    expect(h.lum.inkSoft - h.lum.muted, '深色次/弱步距').toBeGreaterThan(0.05);
  });

  test('popup：标签 muted / 数值 ink（主次分明）', async ({ extContext, extensionId }) => {
    const popup = await extContext.newPage();
    try {
      await popup.setViewportSize({ width: 600, height: 400 });
      await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'load' });
      await popup.waitForTimeout(1000);
      const colors = await popup.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.display = 'block';
        document.body.appendChild(probe);
        const token = (name: string, prop: 'color' | 'backgroundColor'): string => {
          (probe.style as unknown as Record<string, string>)[prop] = `var(${name})`;
          const value = getComputedStyle(probe)[prop];
          return value;
        };
        const ink = token('--ui-ink', 'color');
        const muted = token('--ui-muted', 'color');
        probe.style.backgroundColor = 'var(--ui-surface-2)';
        probe.remove();
        const label = document.querySelector('.text-ui-small');
        const value = document.querySelector('.text-ui-title-lg');
        return {
          ink,
          muted,
          labelColor: label ? getComputedStyle(label).color : null,
          valueColor: value ? getComputedStyle(value).color : null,
        };
      });
      expect(colors.labelColor, 'popup 统计标签应为 muted').toBe(colors.muted);
      expect(colors.valueColor, 'popup 数值应为 ink').toBe(colors.ink);
    } finally {
      await popup.close();
    }
  });
});
