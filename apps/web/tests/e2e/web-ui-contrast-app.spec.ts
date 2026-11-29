import { test, expect } from '@playwright/test';
import { boot, teardown, openMediaFilters } from './ui-probe-helpers';

/**
 * 应用级 `prefers-contrast: more`（macOS 增强对比 / Windows 对比主题）实测。
 *
 * 原语探针验证的是**令牌对**（`--ui-muted`/`--ui-line-strong` 对 `--ui-surface`）；
 * 真实控件常落在 **页面底色**（`--ui-page`）或半透明容器里 —— 页面底色比白卡深，
 * 对白卡 3.18:1 的边界在页面底色上可能只有 2.90:1（实测抓到过），因此必须在应用里量。
 */
async function emulateContrastMore(page: import('@playwright/test').Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-contrast', value: 'more' }],
  });
}

test.describe('增强对比模式（prefers-contrast: more）应用级', () => {
  test('浅色 + 深色：弱化文字 ≥4.5，控件边界对页面底色 ≥3', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await emulateContrastMore(page);
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await openMediaFilters(page);

      const audit = () =>
        page.evaluate(() => {
          const parse = (value: string) => {
            const match = value.match(/rgba?\(([^)]+)\)/);
            if (!match) return null;
            const parts = match[1]!.split(',').map((part) => Number.parseFloat(part.trim()));
            return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
          };
          const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
            const channel = (value: number) => {
              const scaled = value / 255;
              return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
          };
          const ratio = (fg: { r: number; g: number; b: number }, bg: typeof fg) => {
            const first = luminance(fg);
            const second = luminance(bg);
            const value = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
            return Math.round(value * 100) / 100;
          };
          const opaqueBackground = (start: Element | null) => {
            let node: Element | null = start;
            while (node) {
              const parsed = parse(getComputedStyle(node).backgroundColor);
              if (parsed && parsed.a > 0.5) return parsed;
              node = node.parentElement;
            }
            return parse(getComputedStyle(document.documentElement).backgroundColor);
          };

          const mutedText = document.querySelector(
            '.mv-hero p, .topbar-health, .muted',
          ) as HTMLElement | null;
          const mutedRatio =
            mutedText && opaqueBackground(mutedText)
              ? ratio(parse(getComputedStyle(mutedText).color)!, opaqueBackground(mutedText))
              : null;

          // 控件边界：从搜索输入向上找到画边框的壳
          const input = document.querySelector('.mv-filters input[type="search"]');
          let shell: Element | null = input;
          while (shell) {
            const style = getComputedStyle(shell);
            if (style.borderTopStyle === 'solid' && Number.parseFloat(style.borderTopWidth) >= 1) {
              break;
            }
            shell = shell.parentElement;
          }
          const borderRatio = shell
            ? ratio(parse(getComputedStyle(shell).borderTopColor)!, opaqueBackground(shell))
            : null;

          const chip = document.querySelector('[data-ui-chip]:not([aria-pressed="true"])');
          const chipRatio = chip
            ? ratio(
                parse(getComputedStyle(chip).borderTopColor)!,
                opaqueBackground(chip.parentElement),
              )
            : null;
          const chipBorder = chip ? getComputedStyle(chip).borderTopWidth : null;

          return {
            contrastMore: matchMedia('(prefers-contrast: more)').matches,
            theme: document.documentElement.dataset.theme ?? 'light',
            mutedRatio,
            borderRatio,
            borderStyle: shell ? getComputedStyle(shell).borderTopStyle : null,
            chipRatio,
            chipBorder,
          };
        });

      const light = await audit();
      expect(light.contrastMore, '增强对比媒体特性生效').toBe(true);
      expect(light.theme).toBe('light');
      expect(light.mutedRatio, '浅色弱化文字 ≥4.5').toBeGreaterThanOrEqual(4.5);
      expect(light.borderStyle, '控件壳有实线边框').toBe('solid');
      expect(light.borderRatio, '浅色控件边界对页面底色 ≥3:1').toBeGreaterThanOrEqual(3);
      expect(light.chipBorder, '浅色 chips 有 1px 边框').toBe('1px');
      expect(light.chipRatio, '浅色 chips 边界 ≥3:1（增强对比下加深）').toBeGreaterThanOrEqual(3);

      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(250);
      const dark = await audit();
      expect(dark.theme).toBe('dark');
      expect(dark.mutedRatio, '深色弱化文字 ≥4.5').toBeGreaterThanOrEqual(4.5);
      expect(dark.borderRatio, '深色控件边界对页面底色 ≥3:1').toBeGreaterThanOrEqual(3);
      expect(dark.chipRatio, '深色 chips 边界 ≥3:1').toBeGreaterThanOrEqual(3);
    } finally {
      teardown(booted);
    }
  });

  test('默认模式（无媒体偏好）：表单控件边界对实际底色 ≥3（浅/深）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await openMediaFilters(page);

      const audit = () =>
        page.evaluate(() => {
          const parse = (value: string) => {
            const match = value.match(/rgba?\(([^)]+)\)/);
            if (!match) return null;
            const parts = match[1]!.split(',').map((part) => Number.parseFloat(part.trim()));
            return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
          };
          const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
            const channel = (value: number) => {
              const scaled = value / 255;
              return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
          };
          const ratio = (fg: { r: number; g: number; b: number }, bg: typeof fg) => {
            const first = luminance(fg);
            const second = luminance(bg);
            return (
              Math.round(
                ((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)) * 100,
              ) / 100
            );
          };
          const background = (start: Element | null) => {
            let node: Element | null = start;
            while (node) {
              const parsed = parse(getComputedStyle(node).backgroundColor);
              if (parsed && parsed.a > 0.5) return parsed;
              node = node.parentElement;
            }
            return parse(getComputedStyle(document.documentElement).backgroundColor)!;
          };
          const input = document.querySelector('.mv-filters input[type="search"]');
          let shell: Element | null = input;
          while (shell) {
            const style = getComputedStyle(shell);
            if (style.borderTopStyle === 'solid' && Number.parseFloat(style.borderTopWidth) >= 1) {
              break;
            }
            shell = shell.parentElement;
          }
          if (!shell) return null;
          return {
            theme: document.documentElement.dataset.theme ?? 'light',
            contrastMore: matchMedia('(prefers-contrast: more)').matches,
            boundary: ratio(parse(getComputedStyle(shell).borderTopColor)!, background(shell)),
          };
        });

      const light = await audit();
      expect(light, '存在表单控件壳').not.toBeNull();
      expect(light!.contrastMore, '默认模式未启用增强对比').toBe(false);
      expect(light!.boundary, '浅色默认模式控件边界 ≥3:1').toBeGreaterThanOrEqual(3);

      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(250);
      const dark = await audit();
      expect(dark!.boundary, '深色默认模式控件边界 ≥3:1').toBeGreaterThanOrEqual(3);
    } finally {
      teardown(booted);
    }
  });
});
