/**
 * Per-probe assertion reconciliation (ADR-096).
 *
 * A total-only comparison misses swapped counts (`ui-a -1`, `ui-b +1`) and
 * stale documentation rows. Compare the full probe set and each probe's count.
 */
export function reconcileAssertions({ documentedRows, assertionsPerProbe, probes }) {
  const documented = new Map();
  const mismatches = [];
  for (const row of documentedRows) {
    if (documented.has(row.probe)) {
      mismatches.push({ probe: row.probe, kind: 'duplicate-doc-row', documented: row.count });
    }
    documented.set(row.probe, row.count);
  }
  if (documentedRows.length === 0) {
    mismatches.push({ probe: null, kind: 'no-doc-rows' });
  }

  const disk = new Set(probes);
  for (const [probe, count] of documented) {
    if (!disk.has(probe)) {
      mismatches.push({ probe, kind: 'doc-only', documented: count });
    }
  }
  for (const probe of probes) {
    const expected = documented.get(probe) ?? null;
    const actual = assertionsPerProbe.get(probe) ?? null;
    if (actual === null) {
      mismatches.push({ probe, kind: 'missing-measurement', documented: expected });
    } else if (actual !== expected) {
      mismatches.push({ probe, kind: 'count-mismatch', documented: expected, actual });
    }
  }

  return {
    ok: mismatches.length === 0,
    documentedTotal: [...documented.values()].reduce((sum, n) => sum + n, 0),
    measuredTotal: [...assertionsPerProbe.values()].reduce((sum, n) => sum + (n ?? 0), 0),
    documentedProbes: documented.size,
    mismatches,
  };
}
