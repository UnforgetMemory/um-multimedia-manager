import { test, expect } from '@playwright/test';
import { STATUS_GEOMETRY, STATUS_GEOMETRY_CSS } from '@/entrypoints/content/styles/status-geometry';

test.describe('status geometry responsive contract', () => {
  test('uses shared responsive size values while keeping text on iOS fixed scales', () => {
    expect(STATUS_GEOMETRY.chipPaddingInline).toContain('clamp(');
    expect(STATUS_GEOMETRY.chipMinBlockSize).toContain('clamp(');
    expect(STATUS_GEOMETRY.badgeBlockSize).toContain('clamp(');
    expect(STATUS_GEOMETRY.fabSize).toContain('clamp(');
    expect(STATUS_GEOMETRY.chipFontSize).toMatch(/^\d+px$/);
    expect(STATUS_GEOMETRY.listFontSize).toMatch(/^\d+px$/);
    expect(STATUS_GEOMETRY.controlFontSize).toMatch(/^\d+px$/);
    expect(STATUS_GEOMETRY_CSS).toContain('--umm-status-chip-min-block-size');
    expect(STATUS_GEOMETRY_CSS).toContain('--umm-status-fab-size');
  });
});
