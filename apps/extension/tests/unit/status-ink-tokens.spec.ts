/**
 * Status overlays must use the shared on-fill ink token, not literal #fff
 * (ADR-110). The fallback keeps pages without UMM injection readable.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FILES = [
  'src/entrypoints/content/ui/video-overlay-styles.ts',
  'src/entrypoints/content/ui/video-overlay-recommendations.ts',
];

test('状态浮层白墨统一走 --umm-ink-on-fill，不再写死 #fff', () => {
  for (const file of FILES) {
    const source = readFileSync(file, 'utf8');
    expect(source, `${file} 必须引用 on-fill 令牌`).toContain('var(--umm-ink-on-fill,#fff)');
    expect(source, `${file} 不得保留裸 #fff 墨色`).not.toMatch(
      /(?:color:\s*#fff|active\s*\?\s*'#fff')/,
    );
  }
});
