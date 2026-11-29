import { test, expect } from '@playwright/test';
import {
  collectStoreExport,
  exportFileName,
  replayStoreOf,
  EXPORT_PAGE_SIZE,
} from '@umm/web/export';
import type { ListRecordsResponse } from '@umm/contracts/api';

/** 导出组装（纯函数级；下载行为由 web e2e 覆盖）。 */

type Entry = ListRecordsResponse['entries'][number];

const rec = (index: number): Entry => ({
  key: `movie::${index}`,
  record: {
    url: `https://example.com/${index}`,
    status: 0,
    rating: 0,
    updatedAt: '2026-10-09T00:00:00.000Z',
    linkedIds: {},
  },
});

test.describe('apps/web 导出组装', () => {
  test('分页拉全库：页满续拉、页不满即停；offset 以 500 步进', async () => {
    const calls: number[] = [];
    const pages: Entry[][] = [
      Array.from({ length: EXPORT_PAGE_SIZE }, (_, i) => rec(i)),
      Array.from({ length: EXPORT_PAGE_SIZE }, (_, i) => rec(EXPORT_PAGE_SIZE + i)),
      [rec(1000), rec(1001)],
    ];
    const out = await collectStoreExport(
      'douban_records',
      async (offset) => {
        calls.push(offset);
        return pages[calls.length - 1] ?? [];
      },
      () => new Date('2026-10-09T12:00:00.000Z'),
    );

    expect(calls).toEqual([0, 500, 1000]);
    expect(out.store).toBe('douban_records');
    expect(out.ingestStore, '写入线 store 直接可用于 ingest').toBe('douban_records');
    expect(out.exportedAt).toBe('2026-10-09T12:00:00.000Z');
    expect(out.count).toBe(EXPORT_PAGE_SIZE * 2 + 2);
    expect(out.entries[0]?.key).toBe('movie::0');
    expect(out.entries.at(-1)?.key).toBe('movie::1001');
  });

  test('空库：一次调用即停（count 0）', async () => {
    const calls: number[] = [];
    const out = await collectStoreExport('douban_records', async (offset) => {
      calls.push(offset);
      return [];
    });
    expect(calls).toEqual([0]);
    expect(out.count).toBe(0);
    expect(out.entries).toEqual([]);
  });

  test('物理表名 → 写入线 store：导出载荷可直接复放 ingest', () => {
    expect(replayStoreOf('douban_movie')).toBe('douban_records');
    expect(replayStoreOf('bangumi_tv')).toBe('bangumi_records');
    expect(replayStoreOf('neodb_music')).toBe('neodb_records');
    expect(replayStoreOf('douban_records')).toBe('douban_records');
    expect(replayStoreOf('odd_table')).toBe('odd_table');
  });

  test('文件名：store 安全化 + 日期切片', () => {
    expect(exportFileName('douban_records', '2026-10-09T12:00:00.000Z')).toBe(
      'umm-douban_records-2026-10-09.json',
    );
    expect(exportFileName('a/b c', '2026-01-02T00:00:00.000Z')).toBe('umm-a_b_c-2026-01-02.json');
  });
});
