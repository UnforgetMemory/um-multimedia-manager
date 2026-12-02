import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * SPA 令牌桥守卫（ADR-033 D9）。
 *
 * popup/options 通过 webui.css 导入 @umm/web-ui theme.css，其遗留 shadcn 语义别名
 * 必须指向 iOS 令牌；否则会出现「蓝按钮 + 靛蓝卡片」的混搭（本波次修复前的真实状态）。
 *
 * 三条不变式：
 *  1. 核心角色在亮色块里逐一映射到对应 --ui-*（不是 static 靛蓝阶）；
 *  2. `.dark` 块不再覆盖这些角色（深色由 data-theme 翻转，重复覆盖会压死翻转）；
 *  3. 字体走 Tier-1 `--umm-static-font-body`（不引用 @theme 的 --font-body：
 *     后者按工具类使用情况条件发射，会静默消失），首屏预涂色与 --ui-page 一致。
 */
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const read = (rel: string): string => readFileSync(`${ROOT}${rel}`, 'utf8');

const STYLE_CSS = read('apps/extension/src/libraries/styles/style.css');
const BRIDGE_CSS = read('apps/extension/src/libraries/styles/webui-bridge.css');
const THEME_CSS = read('packages/web-ui/src/theme.css');
const STATIC_CSS = read('apps/extension/src/libraries/styles/tokens.static.css');
const POPUP_HTML = read('apps/extension/src/entrypoints/popup/index.html');
const OPTIONS_HTML = read('apps/extension/src/entrypoints/options/index.html');

/** 亮色块：从 `:root {` 到第一个 `.dark {` 之前。 */
const LIGHT = STYLE_CSS.slice(STYLE_CSS.indexOf(':root {'), STYLE_CSS.indexOf('  .dark {'));

const EXPECTED: Array<[string, string]> = [
  ['--background', '--ui-page'],
  ['--foreground', '--ui-ink'],
  ['--card', '--ui-surface'],
  ['--popover', '--ui-surface'],
  ['--primary', '--ui-brand-solid'],
  ['--primary-foreground', '--ui-brand-solid-ink'],
  ['--secondary', '--ui-surface-2'],
  ['--secondary-foreground', '--ui-ink-soft'],
  ['--muted', '--ui-surface-2'],
  ['--muted-foreground', '--ui-muted'],
  ['--accent', '--ui-surface-2'],
  ['--destructive', '--ui-danger'],
  ['--border', '--ui-line'],
  ['--input', '--ui-control-line'],
  ['--ring', '--ui-brand'],
  ['--primary-container', '--ui-brand-soft'],
  ['--on-primary-container', '--ui-brand'],
  ['--sidebar', '--ui-surface'],
  ['--sidebar-primary', '--ui-brand-solid'],
  ['--umm-brand-accent', '--ui-brand'],
  ['--umm-color-status-watched', '--ui-st-doing'],
  ['--umm-color-status-done', '--ui-st-done'],
  ['--umm-color-surface-secondary', '--ui-surface-2'],
  ['--umm-color-text-tertiary', '--ui-muted'],
];

test.describe('SPA 令牌桥（ADR-033 D9）', () => {
  test('核心角色逐项映射到 iOS 令牌', () => {
    const wrong = EXPECTED.filter(
      ([role, token]) => !new RegExp(`${role}: var\\(${token}\\);`).test(LIGHT),
    ).map(([role, token]) => `${role} → ${token}`);
    expect(wrong, `未映射到 iOS 令牌：${wrong.join(', ')}`).toEqual([]);
  });

  test('深色块不再覆盖已映射角色（由 data-theme 翻转）', () => {
    const darkStart = STYLE_CSS.indexOf('  .dark {');
    const darkBlock = STYLE_CSS.slice(darkStart, STYLE_CSS.indexOf('\n  }', darkStart));
    const overridden = EXPECTED.filter(([role]) => new RegExp(`${role}:`).test(darkBlock)).map(
      ([role]) => role,
    );
    expect(overridden, `dark 块重复覆盖（会压死自动翻转）：${overridden.join(', ')}`).toEqual([]);
  });

  test('字体走 Tier-1 静态令牌，且令牌存在', () => {
    expect(STATIC_CSS, '缺少 --umm-static-font-body').toContain('--umm-static-font-body:');
    expect(STYLE_CSS, 'SPA 字体未引用 Tier-1 令牌').toMatch(
      /html,\s*body\s*{\s*font-family: var\(--umm-static-font-body\);/,
    );
    expect(STYLE_CSS, '不应依赖条件发射的 @theme 字体变量').not.toContain(
      'font-family: var(--font-body)',
    );
  });

  test('首屏预涂色与 --ui-page 一致', () => {
    for (const [name, html] of [
      ['popup', POPUP_HTML],
      ['options', OPTIONS_HTML],
    ] as const) {
      expect(html, `${name} 亮色预涂`).toContain('background-color: #f2f2f7;');
      expect(html, `${name} 暗色预涂`).toContain('background-color: #000000;');
      expect(html, `${name} 残留旧暖纸色`).not.toMatch(/#f7f4ef|#0c0a09/);
    }
  });

  /*
   * ADR-091: the bridge has no @layer, so any alias it repeats wins over style.css's
   * @layer base. Theme-aware on-colors and status aliases therefore live in style.css only.
   */
  test('bridge 不重复定义主题感知别名（无 layer 会压过 style.css）', () => {
    const singleSourced = [
      '--destructive-foreground',
      '--success-on',
      '--warning-on',
      '--error-on',
      '--info-on',
      '--sidebar-primary-foreground',
      '--umm-color-status-unknown',
      '--umm-color-status-unwatched',
      '--umm-color-status-watched',
      '--umm-color-status-done',
      '--umm-color-error',
    ];
    const duplicated = singleSourced.filter((name) => new RegExp(`${name}:`).test(BRIDGE_CSS));
    expect(duplicated, `bridge 重复定义（会压过主题翻转）：${duplicated.join(', ')}`).toEqual([]);
  });

  test('on-color 在两套主题都达到 AA 4.5（源码解析，不需要浏览器）', () => {
    const luminance = (hex: string): number => {
      const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
      const [r = 0, g = 0, b = 0] = channels.map((c) =>
        c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string): number => {
      const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const declarations = (css: string, name: string): string[] =>
      [...css.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))].map((m) => (m[1] ?? '').trim());
    const resolve = (value: string): string => {
      const ref = value.match(/var\((--[a-z0-9-]+)\)/)?.[1];
      if (!ref) return value;
      const found = [
        ...STATIC_CSS.matchAll(new RegExp(`${ref}:\\s*(#[0-9a-fA-F]{6})`, 'g')),
      ][0]?.[1];
      return found ?? value;
    };

    const darkStart = STYLE_CSS.indexOf('  .dark {');
    const darkBlock = STYLE_CSS.slice(darkStart, STYLE_CSS.indexOf('\n  }', darkStart));
    const themeColor = (name: string, index: number): string =>
      (declarations(THEME_CSS, name)[index] ?? '').replace(/\/\*.*?\*\//g, '').trim();

    const pairs: Array<[string, string, number]> = [
      ['--success-on', '--ui-success', 0],
      ['--warning-on', '--ui-warn', 0],
      ['--error-on', '--ui-danger', 0],
      ['--info-on', '--ui-brand', 0],
    ];
    const failures: string[] = [];
    for (const [onName, fillName, index] of pairs) {
      const lightOn = resolve(LIGHT.match(new RegExp(`${onName}:\\s*([^;]+);`))?.[1] ?? '');
      const darkOn = resolve(darkBlock.match(new RegExp(`${onName}:\\s*([^;]+);`))?.[1] ?? '');
      const lightFill = themeColor(fillName, index);
      const darkFill = themeColor(fillName, index + 1);
      for (const [theme, on, fill] of [
        ['light', lightOn, lightFill],
        ['dark', darkOn, darkFill],
      ] as const) {
        const ratio = contrast(on.toLowerCase(), fill.toLowerCase());
        if (ratio < 4.5) failures.push(`${theme} ${onName} on ${fill}: ${ratio.toFixed(2)}`);
      }
    }
    expect(failures, `对比度不足 4.5:1：${failures.join(' · ')}`).toEqual([]);
  });
});
