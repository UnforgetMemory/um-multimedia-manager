import { test, expect } from '@playwright/test';
import {
  STATUS_COLORS,
  STATUS_TEXT_COLORS_DARK,
} from '@/entrypoints/content/ui/video-overlay-pure';
import {
  sBadge,
  sBtnFloat,
  sCancelBtn,
  sSaveBtn,
  sStatusBtn,
  type ThemeVars,
} from '@/entrypoints/content/ui/video-overlay-styles';

/**
 * ADR-040：视频浮层（Bilibili/YouTube）与列表徽章并入 ADR-033 iOS 语言。
 *
 * 钉住状态色板（fill 档 + 深色宿主卡文字档）、真实承载面对比度（AA 4.5）、
 * 以及几何/动效刻度。bite 边界：把 STATUS_COLORS 改回旧 slate/amber/green-700/blue-600、
 * 或让 sBadge 在深色下仍用 fill 档，对应用例立即变红。
 */

const DARK_HOST_CARDS = ['#2a2a3e', '#212121'] as const; // bilibili / youtube 深色卡

const LIGHT_THEME: ThemeVars = {
  card: '#ffffff',
  fg: '#1c1c1e',
  border: '#e5e7eb',
  overlay: 'rgba(0,0,0,0.45)',
  bbg: '#ffffff',
  mutedFg: '#636366',
  ratingBtnBg: '#f3f4f6',
  ratingBtnFg: '#374151',
};

const DARK_THEME: ThemeVars = {
  card: '#2a2a3e',
  fg: '#e0e0e0',
  border: '#3a3a4e',
  overlay: 'rgba(0,0,0,0.6)',
  bbg: '#3a3a4e',
  mutedFg: '#aaa',
  ratingBtnBg: '#3a3a4e',
  ratingBtnFg: '#ccc',
};

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const channel = (offset: number): number => {
    const v = parseInt(h.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(fg: string, bg: string): number {
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x) as [number, number];
  return (a + 0.05) / (b + 0.05);
}

test.describe('video overlay status palette — ADR-040 iOS role map', () => {
  test('fill palette = iOS status family (wish violet / done green / doing blue / none neutral)', () => {
    expect([...STATUS_COLORS]).toEqual(['#69696e', '#8944ab', '#1b7a3d', '#0066cc']);
    // 旧 pre-iOS 调色板禁止回退
    for (const stale of ['#4d5870', '#b45309', '#047857', '#2563eb']) {
      expect([...STATUS_COLORS]).not.toContain(stale);
    }
  });

  test('dark-card text tiers are the bright iOS variants', () => {
    expect([...STATUS_TEXT_COLORS_DARK]).toEqual(['#98989d', '#bf8be0', '#4cd07d', '#64b5ff']);
  });

  test('AA: white ink clears 4.5:1 on every status fill (FAB / active chip / listing badge)', () => {
    for (const fill of STATUS_COLORS) {
      expect(contrast('#ffffff', fill), `white on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('AA: badge text clears 4.5:1 on every real host card it can sit on', () => {
    // light host card（白色）用 fill 档当文字色
    for (const text of STATUS_COLORS) {
      expect(contrast(text, LIGHT_THEME.card), `light ${text}`).toBeGreaterThanOrEqual(4.5);
    }
    // dark host cards 用 dark 文字档
    for (const card of DARK_HOST_CARDS) {
      for (const text of STATUS_TEXT_COLORS_DARK) {
        expect(contrast(text, card), `dark ${text} on ${card}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test('sBadge picks the right tier per theme and stays on the iOS geometry scale', () => {
    const light = sBadge(LIGHT_THEME, 1, false);
    expect(light).toContain('color:#8944ab');
    expect(light).toContain('border-radius:var(--umm-status-badge-radius,8px)');
    expect(light).toContain('font-size:var(--umm-status-badge-font-size,11px)');

    const dark = sBadge(DARK_THEME, 1, true);
    expect(dark).toContain('color:#bf8be0');
    expect(dark).toContain('border:1.5px solid #bf8be0');
  });

  test('sStatusBtn: active = fill + white, inactive = per-theme accent; radius 10 / fast motion', () => {
    const active = sStatusBtn(1, 1, false);
    expect(active).toContain('background:#8944ab');
    expect(active).toContain('color:var(--umm-ink-on-fill,#fff)');
    expect(active).toContain('border-radius:var(--umm-status-control-radius,10px)');
    expect(active).toContain('transition:background-color 120ms');

    expect(sStatusBtn(1, 0, false)).toContain('color:#8944ab');
    expect(sStatusBtn(1, 0, true)).toContain('color:#bf8be0');
  });

  test('geometry/motion: FAB radius 12 + iOS durations, action buttons radius 10', () => {
    const fab = sBtnFloat(LIGHT_THEME, 2, 'system-ui');
    expect(fab).toContain('border-radius:var(--umm-status-control-radius,12px)');
    expect(fab).toContain('240ms cubic-bezier(0.25,0.1,0.25,1)');
    expect(fab).not.toContain('border-radius:14px');

    expect(sCancelBtn(LIGHT_THEME)).toContain('border-radius:10px');
    expect(sSaveBtn(2)).toContain('border-radius:10px');
  });
});
