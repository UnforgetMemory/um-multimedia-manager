/**
 * zh-HK is derived from zh-TW + 17 overrides (ADR-113): the two dictionaries
 * must keep the same key set, and only the documented override keys may differ.
 */
import { expect, test } from '@playwright/test';
import zhHK from '@/entrypoints/content/i18n/locales/zh-HK';
import zhTW from '@/entrypoints/content/i18n/locales/zh-TW';

const hk = zhHK as Record<string, string>;
const tw = zhTW as Record<string, string>;

const OVERRIDES = [
  'Manual Add',
  'Panel Title',
  'ID Placeholder',
  'Added Msg',
  'Save',
  'Copy Magnet',
  'Copy Done',
  'No New Magnets',
  'JavDB Detected',
  'sht.search_by',
  'douban.rating.3',
  'douban.footer.jobs',
  'douban.footer.contact',
  'douban.footer.app',
  'douban.interest.err_session_maybe',
  'douban.interest.err_session',
  'douban.interest.err_not_logged_in_refresh',
] as const;

test('zh-HK 与 zh-TW 键集完全一致', () => {
  expect(Object.keys(zhHK).sort()).toEqual(Object.keys(zhTW).sort());
  expect(Object.keys(zhHK)).toHaveLength(426);
});

test('只有登记的 17 个键允许用词不同，其余值逐条相等', () => {
  const overrideSet = new Set<string>(OVERRIDES);
  expect(overrideSet.size).toBe(17);
  const differing = Object.keys(tw).filter((key) => hk[key] !== tw[key]);
  expect(differing.sort()).toEqual([...OVERRIDES].sort());
  for (const key of Object.keys(tw)) {
    if (!overrideSet.has(key)) expect(hk[key], key).toBe(tw[key]);
  }
});
