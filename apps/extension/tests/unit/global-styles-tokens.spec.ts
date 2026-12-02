import { test, expect } from '@playwright/test';
import {
  THEME_VARS,
  THEME_VARS_DARK,
  UI_COMPONENT_STYLES,
} from '@/entrypoints/content/styles/global';
import { STATUS_CHIP_STYLES } from '@/entrypoints/content/styles/badge-styles';

/**
 * Layer 3 主题动态适配令牌回归测试。
 *
 * 统一适配纪律：usl 变量链 = var(--umm-*, var(--umm-*, 旧 fallback))——
 * usl 已注入的页面（色花堂等）吃双主题令牌，未注入的旧站点行为不变。
 * 面板/输入/按钮/标签禁止出现裸 hex 声明（只在 var() fallback 内保留旧值）。
 */

const BARE_HEX_DECL_RE = /(?:background|color|border[^;]*):\s*#[0-9a-fA-F]{3,8}\s*(?:;|$)/g;

test.describe('THEME_VARS / THEME_VARS_DARK — 双主题状态令牌', () => {
  test('状态 chip 辅助文字保持状态墨色对比度，不再用 opacity 压暗', () => {
    const noteRule =
      STATUS_CHIP_STYLES.match(/\.umm-status-chip \.umm-note\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(noteRule).toContain('color: inherit !important');
    expect(noteRule).not.toMatch(/\bopacity\s*:/);
  });

  test('亮色面：表面/文本/accent/状态文字令牌齐备', () => {
    expect(THEME_VARS).toContain('--umm-surface: #f2f2f7');
    expect(THEME_VARS).toContain('--umm-surface-raised: #ffffff');
    expect(THEME_VARS).toContain('--umm-overlay-text-primary: #1c1c1e');
    expect(THEME_VARS).toContain('--umm-accent: #0062cc');
    // ADR-037：状态文字档改 iOS st-*/danger 档（web-ui theme.css 同源）。
    expect(THEME_VARS).toContain('--umm-text-done: #1b7a3d');
    expect(THEME_VARS).toContain('--umm-text-none: #c7001c');
    // ADR-037：primary 改 iOS systemBlue solid pair（#0066cc→#0057ad 渐变，白墨）。
    expect(THEME_VARS).toContain(
      '--umm-fill-primary: linear-gradient(180deg, #0066cc 0%, #0057ad 100%)',
    );
  });

  test('暗色翻转：html[data-umm-theme="dark"] 选择器 + 暗面值', () => {
    expect(THEME_VARS_DARK).toContain('html[data-umm-theme="dark"]');
    expect(THEME_VARS_DARK).toContain('--umm-surface: #1c1c1e');
    // ADR-044：legacy 注入层暗面并入 iOS Grouped（raised=surface-2 / hover=vibrancy-2）。
    expect(THEME_VARS_DARK).toContain('--umm-surface-raised: #28282b');
    expect(THEME_VARS_DARK).toContain('--umm-surface-hover: #3a3a3c');
    expect(THEME_VARS_DARK).toContain('--umm-overlay-text-primary: #eaeef5');
    expect(THEME_VARS_DARK).toContain('--umm-fill-primary: #0a6fdb');
    // ADR-036 P2：暗面 accent 改指 iOS brand dark 档（theme.css --ui-brand dark #4a9eff，
    // 对 vibrancy-0 6.18:1）。旧 pin #9ba8f0 属 pre-iOS 调色板，已在 ADR-036 P2 收口时移除。
    expect(THEME_VARS_DARK).toContain('--umm-accent: #4a9eff');
    // ADR-044：暗面文字改 iOS 中性档（web-ui --ui-ink-soft/--ui-muted dark 同值）。
    expect(THEME_VARS_DARK).toContain('--umm-overlay-text-secondary: #c7c7cc');
    expect(THEME_VARS_DARK).toContain('--umm-overlay-text-muted: #8e8e93');
    // ADR-037：暗色状态文字档 = ios-st-done-dark / ios-danger-dark（vibrancy-0 上 8.61/6.03）。
    expect(THEME_VARS_DARK).toContain('--umm-text-done: #4cd07d');
    expect(THEME_VARS_DARK).toContain('--umm-text-none: #ff6961');
  });

  test('明暗配对完整性：两表同键翻转（抽查 5 组角色）', () => {
    for (const key of [
      '--umm-surface',
      '--umm-surface-raised',
      '--umm-overlay-text-primary',
      '--umm-accent',
      '--umm-text-done',
    ]) {
      expect(THEME_VARS).toContain(`${key}: `);
      expect(THEME_VARS_DARK).toContain(`${key}: `);
    }
  });
});

test.describe('UI_COMPONENT_STYLES — usl 变量链 + 旧 fallback 保底', () => {
  test('面板/输入/按钮/标题/标签全部接入 usl 链且保留旧 fallback', () => {
    expect(UI_COMPONENT_STYLES).toContain(
      'background: var(--umm-surface-raised, var(--umm-bg, #ffffff));',
    );
    expect(UI_COMPONENT_STYLES).toContain(
      'border: 1px solid var(--umm-overlay-border, var(--umm-border, #d1d1d6));',
    );
    expect(UI_COMPONENT_STYLES).toContain(
      'background: var(--umm-surface, var(--umm-bg-secondary, #f2f2f7));',
    );
    expect(UI_COMPONENT_STYLES).toContain(
      'color: var(--umm-overlay-text-primary, var(--umm-text-primary, #1c1c1e));',
    );
    expect(UI_COMPONENT_STYLES).toContain(
      'background: var(--umm-fill-primary, var(--umm-link, #0062cc));',
    );
    expect(UI_COMPONENT_STYLES).toContain('color: var(--umm-ink-on-fill, var(--umm-bg, #ffffff));');
    // 次级按钮：静止态用 surface，hover 才升到 surface-hover（旧实现静止态误用 hover 值）。
    expect(UI_COMPONENT_STYLES).toContain(
      'background: var(--umm-surface, var(--umm-bg-secondary, #f2f2f7));',
    );
    expect(UI_COMPONENT_STYLES).toContain(
      'background: var(--umm-surface-hover, var(--umm-bg-secondary, #f0f0f5));',
    );
    expect(UI_COMPONENT_STYLES).toContain(
      'color: var(--umm-overlay-text-secondary, var(--umm-text-secondary, #48484a));',
    );
    expect(UI_COMPONENT_STYLES).toContain('color: var(--umm-accent, var(--umm-link, #0062cc));');
    expect(UI_COMPONENT_STYLES).toContain(
      'color: var(--umm-overlay-text-muted, var(--umm-text-muted, #636366));',
    );
    // ADR-037：控件边界 fallback 由旧 #c9d2e0 改 iOS control-line（#8a8a8e，对白 3.44:1）；
    // 同时删除未定义的 `--umm-overlay-border-strong` 间接层（统一走 THEME_VARS 的 --umm-border-strong）。
    expect(UI_COMPONENT_STYLES).toContain('border: 1px solid var(--umm-border-strong, #8a8a8e);');
  });

  test('主题过渡存在（动态切换平滑）', () => {
    /*
     * ADR-064：时长不再写死字面量，改断言「来自时长刻度」——这样既钉住「主题过渡存在」，
     * 又禁止任何人再把 0.3s 这类魔法数字写回组件样式。
     */
    expect(UI_COMPONENT_STYLES).toContain(
      'transition: background-color var(--umm-dur-slower) ease',
    );
  });

  test('禁止裸 hex 声明：所有 hex 只在 var() fallback 内', () => {
    const matches = UI_COMPONENT_STYLES.match(BARE_HEX_DECL_RE) ?? [];
    expect(matches).toEqual([]);
  });

  test('旧站点保底：fallback 链保留 --umm-* 原始值（未注入 usl 处行为不变）', () => {
    expect(UI_COMPONENT_STYLES).toContain('var(--umm-bg, #ffffff)');
    expect(UI_COMPONENT_STYLES).toContain('var(--umm-bg-secondary, #f2f2f7)');
    expect(UI_COMPONENT_STYLES).toContain('var(--umm-link, #0062cc)');
  });
});
