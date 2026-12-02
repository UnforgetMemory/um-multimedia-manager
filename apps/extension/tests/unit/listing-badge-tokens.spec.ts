/**
 * Listing badges (Bilibili/YouTube homepage) must follow the same status
 * geometry/ink tokens as the detail overlays — hardcoded 11px/#fff drifted from
 * STATUS_GEOMETRY and ignored `--umm-ink-on-fill` (ADR-109).
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FILES = [
  'src/entrypoints/content/ui/bilibili-listing.ts',
  'src/entrypoints/content/ui/youtube-listing.ts',
];

test('列表徽章使用状态几何与墨色令牌，不再写死 11px/#fff', () => {
  for (const file of FILES) {
    const source = readFileSync(file, 'utf8');
    expect(source, `${file} 必须使用 badge 字号令牌`).toContain(
      'font-size: var(--umm-status-badge-font-size, 11px) !important;',
    );
    expect(source, `${file} 必须使用 on-fill 墨色令牌`).toContain(
      'color: var(--umm-ink-on-fill, #ffffff) !important;',
    );
    expect(source).not.toMatch(/font-size:\s*11px\s*!important/);
    expect(source).not.toMatch(/color:\s*#fff\s*!important/);
  }
});

test('status-geometry 仍提供 badge 字号令牌（防止变量名漂移）', () => {
  const geometry = readFileSync('src/entrypoints/content/styles/status-geometry.ts', 'utf8');
  expect(geometry).toContain('badgeFontSize');
  expect(readFileSync('src/entrypoints/content/styles/status-geometry.ts', 'utf8')).toContain(
    '--umm-status-badge-font-size',
  );
});
