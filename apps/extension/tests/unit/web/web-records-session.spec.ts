/**
 * Records session store (ADR-094): the v-if view can unmount/remount without
 * discarding store, filters, page, search, selection or export state.
 *
 * The store exposes reactive proxies (`state.*` / `records.*`) rather than refs:
 * `<script setup>` only auto-unwraps bindings it can prove are refs, so
 * destructured refs would stay refs inside the template.
 */
import { expect, test } from '@playwright/test';
import { nextTick } from 'vue';
import type { ListRecordsQuery, ListRecordsResponse } from '@umm/contracts/api';
import {
  resetRecordsSessionForTests,
  useRecordsSession,
  type RecordsSessionDeps,
} from '@umm/web/records/records-session';

type RecordEntry = ListRecordsResponse['entries'][number];

const ENTRY = {
  key: 'movie::1',
  url: null,
  record: { status: 2, rating: 8, updatedAt: '2026-12-01T00:00:00.000Z' },
} as unknown as RecordEntry;

function deps(calls: ListRecordsQuery[] = []): RecordsSessionDeps {
  return {
    fetchStores: async () => ({ stores: [{ store: 'douban', count: 120 }] as never }),
    fetchRecords: async (query) => {
      calls.push(query);
      return { entries: [ENTRY], total: 120 } as ListRecordsResponse;
    },
    describe: (error) => String(error),
  };
}

test.afterEach(() => resetRecordsSessionForTests());

test('重复获取返回同一存储；筛选/分页/选中状态跨「卸载」保留', () => {
  const first = useRecordsSession(deps());
  first.state.stores = [{ store: 'douban', count: 120 } as never];
  first.state.activeStore = 'douban';
  first.records.statusFilter = '2';
  first.records.searchInput = '诺兰';
  first.records.offset = 50;
  first.state.selected = ENTRY;

  const second = useRecordsSession();
  expect(second, '同一 SPA 会话只创建一次').toBe(first);
  expect(second.state.activeStore).toBe('douban');
  expect(second.records.statusFilter).toBe('2');
  expect(second.records.searchInput).toBe('诺兰');
  expect(second.records.offset).toBe(50);
  expect(second.state.selected).toEqual(ENTRY);
});

test('返回记录视图只刷新数据，不清空筛选/分页/选中项', async () => {
  const calls: ListRecordsQuery[] = [];
  const session = useRecordsSession(deps(calls));
  session.state.stores = [{ store: 'douban', count: 120 } as never];
  session.state.activeStore = 'douban';
  session.records.statusFilter = '2';

  // Let the store-change watcher reset the page first; then put the session on page 2.
  await nextTick();
  await Promise.resolve();
  session.records.offset = 50;
  session.state.selected = ENTRY;
  calls.length = 0;
  await session.loadRecordsData(); // 模拟从电影视图返回时的 refresh

  expect(calls, '返回时刷新当前库当前页').toHaveLength(1);
  expect(calls[0] ?? {}).toMatchObject({ store: 'douban', status: 2, offset: 50 });
  expect(session.records.statusFilter).toBe('2');
  expect(session.records.offset).toBe(50);
  expect(session.state.selected).toEqual(ENTRY);
});

test('reset 会停止旧作用域并创建全新会话（仅测试）', () => {
  const first = useRecordsSession(deps());
  first.state.activeStore = 'douban';
  resetRecordsSessionForTests();
  const second = useRecordsSession(deps());
  expect(second).not.toBe(first);
  expect(second.state.activeStore).toBe('');
});
