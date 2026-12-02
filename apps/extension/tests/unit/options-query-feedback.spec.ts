import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Regression lock for requirement 2 (function consolidation) + requirement 5
 * (interaction feedback).
 *
 * SFCs cannot be compiled by this runner (precedent: spa-toast-a11y.spec.ts),
 * so the contracts are asserted on source fixtures:
 * 1. LinkedTab / RatingTab delegate the whole input→识别→防抖查库 state machine to
 *    `useRecordLookup` (ADR-043); the composable is the only useDebouncedQuery consumer;
 * 2. a failed query must reach the SPA toast (common.loadFailed + errorMessage)
 *    and no silent `catch {` swallow remains;
 * 3. every sehuatang degradation catch keeps a warnLog diagnostic.
 * The end-to-end failure signal is covered by the real use-toast case below.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = (rel: string): string => fs.readFileSync(path.resolve(HERE, '../../src', rel), 'utf8');

const LINKED = SRC('entrypoints/options/tabs/LinkedTab.vue');
const RATING = SRC('entrypoints/options/tabs/RatingTab.vue');
/**
 * The Sehuatang list-page entry is app.ts plus its `app-*` collaborators
 * (app-header-stats / app-notify / app-trailing-writers …). Read them as a set:
 * pinning only app.ts meant a plain god-file split — which moves code without
 * changing behaviour — read as "the guarantee was deleted". Deriving the list
 * from the directory keeps the assertion alive through any further split.
 */
const SHT_DIR = 'scenario/sehuatang';
const SHT_ENTRY_FILES = fs
  .readdirSync(path.resolve(HERE, '../../src', SHT_DIR))
  .filter((f) => f === 'app.ts' || /^app-[a-z-]+\.ts$/.test(f))
  .sort();
const SHT_APP = SHT_ENTRY_FILES.map((f) => SRC(`${SHT_DIR}/${f}`)).join('\n');

test.describe('options query boxes share one debounce source', () => {
  test('both tabs delegate to the shared record-lookup composable', () => {
    for (const tab of [LINKED, RATING]) {
      expect(tab).toContain("from '../use-record-lookup'");
      expect(tab).toContain('useRecordLookup<');
      // 防抖源码只允许在 composable 里出现一次（页签不再各自持有 useDebouncedQuery）
      expect(tab).not.toContain('useDebouncedQuery(');
    }
    const lookupComposable = SRC('entrypoints/options/use-record-lookup.ts');
    // 防抖与消费者同目录：相对导入是简写也是唯一形态（不再跨层引用）
    expect(lookupComposable).toContain("from './use-debounced-query'");
    expect(lookupComposable).toContain('useDebouncedQuery(');
    expect(lookupComposable).toContain('autoDetectPlatform(');
  });

  test('the private debouncedQuery copies are gone', () => {
    for (const tab of [LINKED, RATING]) {
      expect(tab).not.toMatch(/function debouncedQuery/);
      expect(tab).not.toContain('setTimeout(');
      expect(tab).not.toContain('clearTimeout(');
      expect(tab).not.toMatch(/let \w*[Tt]imer\w*:/);
    }
  });

  test('unmount cleanup is delegated to the composable, not hand-rolled per tab', () => {
    for (const tab of [LINKED, RATING]) {
      expect(tab).not.toContain('onUnmounted');
    }
    const composable = SRC('entrypoints/options/use-debounced-query.ts');
    expect(composable).toContain('onUnmounted(dispose)');
    expect(composable).toContain('export const DEBOUNCED_QUERY_DELAY_MS = 500');
  });
});

test.describe('query failure surfaces to the user', () => {
  test('both tabs report a failed query through the SPA toast', () => {
    for (const tab of [LINKED, RATING]) {
      expect(tab).toContain("toast.error(t('common.loadFailed'), errorMessage(error))");
      expect(tab).toContain("from '@/feature/composables/use-toast'");
      expect(tab).toContain("from '@/libraries/utils/error-message'");
    }
  });

  test('no silent catch blocks remain in the tabs or the sehuatang entry', () => {
    for (const file of [LINKED, RATING]) {
      expect(file).not.toMatch(/}\s*catch\s*\{/);
    }
    expect(SHT_APP).not.toMatch(/\.catch\(\(\)\s*=>/);
    // Pin the contract (a warn that forwards the error for this subsystem),
    // not the exact sentence — the degradation wording has already changed once.
    // The diagnostic routes through the logger (warnLog) per the AGENTS.md
    // diagnostic-exit rule; the gate tracks the route, not the raw console call.
    expect(SHT_APP).toMatch(
      /warnLog\(\s*'\[UMM\] Sehuatang global stats read failed[^']*:',\s*error\s*\)/,
    );
  });

  test('wired like the tabs, a rejecting query pushes a visible error toast', async () => {
    const { useToast } = await import('@/feature/composables/use-toast');
    const { useRecordLookup } = await import('@/entrypoints/options/use-record-lookup');
    const { errorMessage } = await import('@/libraries/utils/error-message');

    const toast = useToast();
    const before = toast.toasts.value.length;
    const lookup = useRecordLookup({
      delay: 10,
      query: async () => {
        throw new Error('indexeddb unavailable');
      },
      onError: (error: unknown) => toast.error('common.loadFailed', errorMessage(error)),
    });
    lookup.input.value = '1292052';
    await new Promise((resolve) => setTimeout(resolve, 80));

    const errors = toast.toasts.value.slice(before).filter((t) => t.tone === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('indexeddb unavailable');
    expect(lookup.hasQueryed.value, '失败不得冒充「查过无记录」').toBe(false);
  });
});
