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
});
