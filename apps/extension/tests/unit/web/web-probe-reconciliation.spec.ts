/**
 * Probe assertion reconciliation (ADR-096): totals alone let two probes swap
 * counts while the sum stays constant. The helper compares the full probe set
 * and each probe's count before `web:probes` may exit 0.
 */
import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELPER = path.resolve(
  HERE,
  '../../../../../apps/web/tests/probes/helpers/reconcile-assertions.mjs',
);
const require = createRequire(import.meta.url);
const { reconcileAssertions } = require(HELPER) as {
  reconcileAssertions: (input: {
    documentedRows: Array<{ probe: string; count: number }>;
    assertionsPerProbe: Map<string, number>;
    probes: string[];
  }) => {
    ok: boolean;
    documentedTotal: number;
    measuredTotal: number;
    documentedProbes: number;
    mismatches: Array<{ probe: string | null; kind: string }>;
  };
};

const rows = [
  { probe: 'ui-a', count: 10 },
  { probe: 'ui-b', count: 20 },
];
const measured = (a = 10, b = 20) =>
  new Map<string, number>([
    ['ui-a', a],
    ['ui-b', b],
  ]);

test('逐探针一致才通过（总数相同但互换计数必须失败）', () => {
  const ok = reconcileAssertions({
    documentedRows: rows,
    assertionsPerProbe: measured(),
    probes: ['ui-a', 'ui-b'],
  });
  expect(ok.ok).toBe(true);
  expect(ok.documentedTotal).toBe(30);
  expect(ok.measuredTotal).toBe(30);

  const swapped = reconcileAssertions({
    documentedRows: rows,
    assertionsPerProbe: measured(11, 19),
    probes: ['ui-a', 'ui-b'],
  });
  expect(swapped.measuredTotal, '总数仍然是 30').toBe(30);
  expect(swapped.ok, '互换计数不得通过').toBe(false);
  expect(swapped.mismatches.map((m) => m.probe).sort()).toEqual(['ui-a', 'ui-b']);
});

test('文档多登记 / 实测缺失都失败', () => {
  const docOnly = reconcileAssertions({
    documentedRows: [...rows, { probe: 'ui-gone', count: 3 }],
    assertionsPerProbe: measured(),
    probes: ['ui-a', 'ui-b'],
  });
  expect(docOnly.ok).toBe(false);
  expect(docOnly.mismatches.map((m) => m.kind)).toContain('doc-only');

  const missing = reconcileAssertions({
    documentedRows: rows,
    assertionsPerProbe: new Map([['ui-a', 10]]),
    probes: ['ui-a', 'ui-b'],
  });
  expect(missing.ok).toBe(false);
  expect(missing.mismatches.map((m) => m.kind)).toContain('missing-measurement');
});

test('探针表解析为空即失败（不静默跳过）', () => {
  const empty = reconcileAssertions({
    documentedRows: [],
    assertionsPerProbe: measured(),
    probes: ['ui-a', 'ui-b'],
  });
  expect(empty.ok).toBe(false);
  expect(empty.mismatches.map((m) => m.kind)).toContain('no-doc-rows');
});
