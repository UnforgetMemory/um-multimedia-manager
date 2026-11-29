import { test, expect } from '@playwright/test';
import {
  isManuallyOverridden,
  manualSource,
  type MetadataSources,
} from '@umm/domain/record/metadata-sources';

test.describe('metadata sources — 轻量 provenance（P4-1）', () => {
  test('manualSource 恒 manual=true；isManuallyOverridden 只认 manual 标记', () => {
    const title = manualSource('2026-10-09T00:00:00.000Z');
    const sources: MetadataSources = {
      title,
      rating: { source: 'douban', at: '2026-10-09T00:00:00.000Z' },
    };
    expect(title.manual).toBe(true);
    expect(title.source).toBe('manual');
    expect(isManuallyOverridden(sources, 'title')).toBe(true);
    expect(isManuallyOverridden(sources, 'rating')).toBe(false);
    expect(isManuallyOverridden(sources, 'absent')).toBe(false);
  });

  test('manual=false 显式登记不算覆盖（只认 true）', () => {
    const sources: MetadataSources = {
      title: { source: 'manual', at: '2026-10-09T00:00:00.000Z', manual: false },
    };
    expect(isManuallyOverridden(sources, 'title')).toBe(false);
  });
});
