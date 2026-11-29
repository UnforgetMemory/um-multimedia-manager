import { test, expect } from '@playwright/test';
import { createDialogTheme } from '@/entrypoints/content/ui/doulist-theme';

/**
 * ADR-037：legacy light-DOM 面并入 ADR-033 iOS 语言。
 *
 * 本 spec 钉住 doulist 模态的 role→value 映射（浅/深两套），并禁止 pre-iOS 调色板回退。
 * bite check 边界：把 accent 改回 #3a55ec、或把 textMuted 改回 #5d6a81（白底 4.17:1，AA 不达）
 * 任一处都会让对应用例变红。
 */

const PRE_IOS_VALUES = [
  '#3a55ec', // indigo accent / yes button
  '#7e9bf9', // indigo dark accent
  '#5d6a81', // old muted/thead (4.17:1 on white — AA defect)
  '#6f7d94', // old close icon
  '#98989d', // old dark muted
  '#a9b4c6', // old dark secondary
  '#8b98ad', // old dark muted
  '#c9c9cb', // old dark secondary
  '#f4f4f5', // old dark ink
  '#1a1a1a', // old light ink
  '#10141b', // dark ink on brand fill (solid pair needs white)
  '#161618', // old dark input bg
  '#c9d2e0', // old control border
  '#fafafa', // old header surface
  '#f5f5f5', // old input bg
  '#e8e8e8', // old separator
  '#d0d0d0', // old control border
];

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const channel = (offset: number): number => {
    const v = parseInt(h.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(fg: string, bg: string): number {
  const first = lum(fg);
  const second = lum(bg);
  const hi = Math.max(first, second);
  const lo = Math.min(first, second);
  return (hi + 0.05) / (lo + 0.05);
}

test.describe('doulist modal theme — ADR-037 iOS role map', () => {
  test('light: iOS Grouped surfaces + 3 accessible text tiers + systemBlue pair', () => {
    const t = createDialogTheme(false);
    expect(t.panelBg).toBe('#ffffff'); // --ui-surface
    expect(t.headerBg).toBe('#f0f0f5'); // --ui-surface-2
    expect(t.inputBg).toBe('#f2f2f7'); // --ui-page（内嵌控件底）
    expect(t.textPrimary).toBe('#1c1c1e'); // --ui-ink
    expect(t.textSecondary).toBe('#48484a'); // --ui-ink-soft
    expect(t.textMuted).toBe('#636366'); // --ui-muted（旧 #5d6a81 仅 4.17:1）
    expect(t.accent).toBe('#0062cc'); // --ui-brand 文字档
    expect(t.yesBtnBg).toBe('#0066cc'); // --ui-brand-solid
    expect(t.onAccent).toBe('#ffffff'); // 实底白墨
    expect(t.borderDark).toBe('#8a8a8e'); // --ui-control-line（对白 3.44:1）
    expect(t.checkedColor).toBe('#1b7a3d'); // --ui-st-done
    expect(t.selectedBg).toBe('#e9f2ff'); // --ui-brand-soft
  });

  test('dark: iOS surfaces + white-ink solid button pair', () => {
    const t = createDialogTheme(true);
    expect(t.panelBg).toBe('#1c1c1e'); // --ui-surface dark
    expect(t.headerBg).toBe('#28282b'); // --ui-surface-2 dark
    expect(t.inputBg).toBe('#28282b');
    expect(t.textPrimary).toBe('#ffffff'); // --ui-ink dark
    expect(t.textSecondary).toBe('#c7c7cc'); // --ui-ink-soft dark
    expect(t.textMuted).toBe('#8e8e93'); // --ui-muted dark
    expect(t.accent).toBe('#4a9eff'); // --ui-brand dark
    expect(t.yesBtnBg).toBe('#0a6fdb'); // --ui-brand-solid dark
    expect(t.onAccent).toBe('#ffffff'); // 深墨在 solid 上只有 ~3.6 ⇒ 必须白墨
    expect(t.borderDark).toBe('#7c7c80'); // --ui-control-line dark
    expect(t.checkedColor).toBe('#4cd07d'); // --ui-st-done dark
  });

  test('no pre-iOS palette value leaks through either theme', () => {
    for (const dark of [false, true]) {
      const serialized = Object.values(createDialogTheme(dark)).join('|').toLowerCase();
      for (const bad of PRE_IOS_VALUES) {
        expect(serialized, `${bad} leaked (dark=${dark})`).not.toContain(bad);
      }
    }
  });

  test('AA: text tiers clear 4.5:1 on every surface they actually sit on', () => {
    for (const dark of [false, true]) {
      const t = createDialogTheme(dark);
      const pairs: [string, string, string][] = [
        ['textPrimary/panel', t.textPrimary, t.panelBg],
        ['textSecondary/panel', t.textSecondary, t.panelBg],
        ['textMuted/panel', t.textMuted, t.panelBg],
        ['thead/tableHeader', t.theadText, t.tableHeaderBg],
        ['empty/panel', t.emptyText, t.panelBg],
        ['label/panel', t.labelColor, t.panelBg],
        ['placeholder/input', t.placeholderColor, t.inputBg],
        ['noBtnText/noBtn', t.noBtnText, t.noBtnBg],
      ];
      for (const [label, fg, bg] of pairs) {
        // 只对纯 hex 计算；rgba 背景（毛玻璃/遮罩）不在本断言范围。
        if (!fg.startsWith('#') || !bg.startsWith('#')) continue;
        expect(contrast(fg, bg), `${label} (dark=${dark})`).toBeGreaterThanOrEqual(4.5);
      }
      // 实底按钮白墨对（solid pair 契约）
      const ink = t.onAccent;
      if (ink.startsWith('#') && t.yesBtnBg.startsWith('#')) {
        expect(
          contrast(ink, t.yesBtnBg),
          `onAccent/yesBtnBg (dark=${dark})`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
