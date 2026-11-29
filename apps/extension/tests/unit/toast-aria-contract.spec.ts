import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toastAria } from '@/libraries/toast-aria';
import { toWebuiTone } from '@/feature/composables/use-toast';

/**
 * Toast a11y contract (ADR-026 requirement 5) — the type → role/aria-live table
 * has ONE source (`@/libraries/toast-aria`)；SPA 迁移到 web-ui `UiToaster` 后，
 * 「类型 → tone」的映射由 `toWebuiTone` 负责，必须保持 error 的打断语义：
 *
 *   error            → tone=error  → Toaster role=alert/assertive
 *   success/info/loading → success/info → role=status/polite
 *
 * 内容脚本（FloatingToast）与后台注入器继续直接消费 toast-aria 表。
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => fs.readFileSync(path.resolve(HERE, '../../', rel), 'utf8');

test.describe('toast-aria contract table', () => {
  test('error interrupts, everything else announces politely', () => {
    expect(toastAria('error')).toEqual({ role: 'alert', live: 'assertive' });
    expect(toastAria('success')).toEqual({ role: 'status', live: 'polite' });
    expect(toastAria('info')).toEqual({ role: 'status', live: 'polite' });
    expect(toastAria('loading')).toEqual({ role: 'status', live: 'polite' });
  });

  test('unknown type degrades to the polite pair', () => {
    expect(toastAria('nonsense')).toEqual({ role: 'status', live: 'polite' });
  });
});

test.describe('toast consumers reference the single source', () => {
  const consumers = [
    'src/entrypoints/content/utils/toast.ts',
    'src/entrypoints/background/handlers/toast.ts',
  ];

  for (const file of consumers) {
    test(`${file} imports @/libraries/toast-aria`, () => {
      expect(read(file)).toContain('@/libraries/toast-aria');
    });
  }

  test('no consumer keeps its own role/aria-live literal mapping', () => {
    for (const file of consumers) {
      const src = read(file);
      expect(src, file).not.toContain("'assertive' : 'polite'");
      expect(src, file).not.toContain("'alert' : 'status'");
    }
    expect(read('src/entrypoints/content/utils/toast.ts')).not.toContain(
      "setAttribute('role', 'alert')",
    );
    expect(read('src/entrypoints/background/handlers/toast.ts')).not.toContain(
      "setAttribute('role', 'alert')",
    );
  });
});

test.describe('SPA 适配层（web-ui UiToaster）保持打断语义', () => {
  test('扩展 ToastType → web-ui tone 映射与 toast-aria 一致', () => {
    expect(toWebuiTone('error')).toBe('error');
    expect(toWebuiTone('success')).toBe('success');
    expect(toWebuiTone('info')).toBe('info');
    expect(toWebuiTone('loading')).toBe('info');
  });

  test('UiToaster 对 error/warn 使用 alert/assertive，其余 polite', () => {
    const toaster = fs.readFileSync(
      path.resolve(HERE, '../../../../packages/web-ui/src/toast/Toaster.vue'),
      'utf8',
    );
    expect(toaster).toContain(
      `:role="toast.tone === 'warn' || toast.tone === 'error' ? 'alert' : 'status'"`,
    );
    expect(toaster).toContain(
      `:aria-live="toast.tone === 'warn' || toast.tone === 'error' ? 'assertive' : 'polite'"`,
    );
  });
});
