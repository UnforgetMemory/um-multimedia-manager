import { test, expect } from '@playwright/test';
import { applyProvenance, PROVENANCE_PROTECTED_FIELDS } from '@umm/domain/record/provenance-apply';
import { manualSource } from '@umm/domain/record/metadata-sources';

/**
 * Provenance 生效值解析（P1；简报 provenance-wave-brief.md §4）——
 * 「manual 永不被采集覆盖」在写边界纯函数上的规则矩阵 + copy-on-write。
 * 规则来源：data-model.md §3.3。
 */

const NOW = '2026-10-10T00:00:00.000Z';
const OLD_AT = '2026-10-01T00:00:00.000Z';
const ORIGIN = 'douban';

type Rec = {
  url: string;
  status: number;
  rating: number;
  comment?: string;
  linkedIds: Record<string, string>;
  sources?: Record<string, { source: string; at: string; manual?: boolean }>;
};

function rec(over: Partial<Rec> = {}): Rec {
  return {
    url: 'https://movie.douban.com/subject/1/',
    status: 2,
    rating: 8,
    comment: 'old',
    linkedIds: {},
    ...over,
  };
}

test('无旧记录：保护字段照写并盖采集来源', () => {
  const out = applyProvenance(undefined, rec(), ORIGIN, NOW);
  expect(out.rating).toBe(8);
  expect(out.sources?.rating).toEqual({ source: ORIGIN, at: NOW });
  expect(out.sources?.status).toEqual({ source: ORIGIN, at: NOW });
  expect(out.sources?.comment).toEqual({ source: ORIGIN, at: NOW });
});

test('manual 字段被采集写跳过（值+登记均保留旧）；其余字段照写盖章', () => {
  const old = rec({ rating: 9, sources: { rating: manualSource(OLD_AT) } });
  const out = applyProvenance(old, rec({ rating: 3, status: 1 }), ORIGIN, NOW);
  // manual rating：值保留 9、登记保留 manual（不被覆盖）
  expect(out.rating).toBe(9);
  expect(out.sources?.rating).toEqual({ source: 'manual', at: OLD_AT, manual: true });
  // 非 manual status：采集值生效并盖章
  expect(out.status).toBe(1);
  expect(out.sources?.status).toEqual({ source: ORIGIN, at: NOW });
});

test('manual 字段在 incoming 整字段缺失时也放回（替换语义不得清掉手工值）', () => {
  const old = rec({ comment: '手写备注', sources: { comment: manualSource(OLD_AT) } });
  const incoming = rec();
  delete incoming.comment;
  const out = applyProvenance(old, incoming, ORIGIN, NOW);
  expect(out.comment).toBe('手写备注');
  expect(out.sources?.comment).toEqual({ source: 'manual', at: OLD_AT, manual: true });
});

test('非 manual 字段在 incoming 缺失时随替换语义缺省（含其来源登记）', () => {
  const old = rec({ sources: { comment: { source: ORIGIN, at: OLD_AT } } });
  const incoming = rec();
  delete incoming.comment;
  const out = applyProvenance(old, incoming, ORIGIN, NOW);
  expect(out.comment).toBeUndefined();
  expect(out.sources?.comment).toBeUndefined();
});

test('0 是有效值：status/rating 为 0 仍照常盖章（不落 falsy 陷阱）', () => {
  const out = applyProvenance(undefined, rec({ status: 0, rating: 0 }), ORIGIN, NOW);
  expect(out.status).toBe(0);
  expect(out.rating).toBe(0);
  expect(out.sources?.status).toEqual({ source: ORIGIN, at: NOW });
  expect(out.sources?.rating).toEqual({ source: ORIGIN, at: NOW });
});

test('caller 内联 sources 的非保护字段登记原样保留', () => {
  const incoming = rec({
    sources: { linkedIds: { source: 'manual', at: OLD_AT, manual: true } },
  });
  const out = applyProvenance(undefined, incoming, ORIGIN, NOW);
  expect(out.sources?.linkedIds).toEqual({ source: 'manual', at: OLD_AT, manual: true });
  expect(out.sources?.rating).toEqual({ source: ORIGIN, at: NOW });
});

test('copy-on-write：不改写入参（旧记录 / 本次写入均原样）', () => {
  const old = rec({ rating: 9, sources: { rating: manualSource(OLD_AT) } });
  const incoming = rec({ rating: 3 });
  const oldBefore = JSON.stringify(old);
  const incomingBefore = JSON.stringify(incoming);
  applyProvenance(old, incoming, ORIGIN, NOW);
  expect(JSON.stringify(old)).toBe(oldBefore);
  expect(JSON.stringify(incoming)).toBe(incomingBefore);
});

test('保护集冻结声明：恰为 status/rating/comment', () => {
  expect([...PROVENANCE_PROTECTED_FIELDS]).toEqual(['status', 'rating', 'comment']);
});
