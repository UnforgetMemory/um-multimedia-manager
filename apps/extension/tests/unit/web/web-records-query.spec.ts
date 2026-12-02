/**
 * 记录镜像查询状态机（`apps/web/src/use-records-query.ts`，ADR-057）。
 *
 * 只测纯状态机 + 依赖注入，不碰 DOM/网络：
 * - **竞态**：快速切库时慢的旧响应后到，不得覆盖新数据（e2e 里只能靠人为延迟，很不稳）；
 * - **偏移越界回退**：外部 sync 删行导致当前页空了，要退到最后一个有数据的页；
 * - **分页判据**：总数恰为整页时不得还能「下一页」（历史实测 50 条 → 第 2 / 1 页）。
 *
 * 这些分支在浏览器里都只在竞态/边界下出现，单测是最经济的钉法；视觉与交互仍由
 * `web-records` / `web-filter-consistency` / `web-search-race` 等 e2e 覆盖。
 */
import { test, expect } from '@playwright/test';
import { effectScope, nextTick, ref } from 'vue';
import type { ListRecordsQuery, ListRecordsResponse } from '@umm/contracts/api';
import { RECORDS_PAGE_SIZE, useRecordsQuery } from '@umm/web/use-records-query';

type Entry = ListRecordsResponse['entries'][number];

function entry(key: string): Entry {
  return { key, record: { comment: '' } } as unknown as Entry;
}

function response(keys: string[], total = keys.length): ListRecordsResponse {
  return { entries: keys.map(entry), total } as ListRecordsResponse;
}

/** 可手动结算的 Promise（模拟慢响应）。 */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

interface Harness {
  scope: ReturnType<typeof effectScope>;
  queries: ListRecordsQuery[];
  activeStore: ReturnType<typeof ref<string>>;
  error: ReturnType<typeof ref<string>>;
  query: ReturnType<typeof useRecordsQuery>;
}

function harness(respond: (query: ListRecordsQuery) => Promise<ListRecordsResponse>): Harness {
  const scope = effectScope();
  const queries: ListRecordsQuery[] = [];
  const activeStore = ref('douban_records');
  const error = ref('');
  const query = scope.run(() =>
    useRecordsQuery({
      activeStore,
      stores: ref([{ store: 'douban_records', count: 3 }]),
      error,
      fetchRecords: (q) => {
        queries.push(q);
        return respond(q);
      },
      describe: (e) => (e instanceof Error ? e.message : String(e)),
    }),
  ) as ReturnType<typeof useRecordsQuery>;
  return { scope, queries, activeStore, error, query };
}

test.describe('记录查询状态机', () => {
  test('取数成功后填表：查询串带 store/limit/offset，total 反映筛选后总数', async () => {
    const h = harness(async () => response(['a', 'b'], 2));
    await h.query.refresh();
    expect(h.queries[0]).toMatchObject({
      store: 'douban_records',
      limit: RECORDS_PAGE_SIZE,
      offset: 0,
    });
    expect(h.query.entries.value).toHaveLength(2);
    expect(h.query.filteredTotal.value).toBe(2);
    expect(h.query.loading.value).toBe(false);
    h.scope.stop();
  });

  test('慢的旧响应后到被丢弃（切库竞态）', async () => {
    const first = deferred<ListRecordsResponse>();
    const second = deferred<ListRecordsResponse>();
    let call = 0;
    const h = harness(() => {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    });

    const slow = h.query.refresh();
    h.activeStore.value = 'neodb_records';
    await nextTick();
    const fast = h.query.refresh();

    // 新请求先回：表格显示 neodb
    second.resolve(response(['neodb-1'], 1));
    await fast;
    expect(h.query.entries.value.map((e) => e.key)).toEqual(['neodb-1']);

    // 旧请求后回：不得覆盖，也不得把 loading 重新打开
    first.resolve(response(['douban-1'], 1));
    await slow;
    expect(h.query.entries.value.map((e) => e.key)).toEqual(['neodb-1']);
    expect(h.query.loading.value).toBe(false);
    h.scope.stop();
  });

  test('偏移越界（外部删行）回退到最后一个有数据的页', async () => {
    // 第 2 页（offset=50）请求时服务端说只剩 3 条 → 回退到 offset=0 再取一次
    const h = harness(async (q) =>
      q.offset === 0 ? response(['a', 'b', 'c'], 3) : response([], 3),
    );
    h.query.offset.value = RECORDS_PAGE_SIZE;
    await h.query.refresh();
    expect(h.queries.map((q) => q.offset)).toEqual([RECORDS_PAGE_SIZE, 0]);
    expect(h.query.offset.value).toBe(0);
    expect(h.query.entries.value).toHaveLength(3);
    h.scope.stop();
  });

  test('总数恰为整页时不能翻到下一页', async () => {
    const h = harness(async () => response(['x'], RECORDS_PAGE_SIZE));
    await h.query.refresh();
    expect(h.query.canNext.value).toBe(false);
    expect(h.query.pageCount.value).toBe(1);
    expect(h.query.currentPage.value).toBe(1);

    // 多一条 → 出现第 2 页
    const h2 = harness(async () => response(['x'], RECORDS_PAGE_SIZE + 1));
    await h2.query.refresh();
    expect(h2.query.canNext.value).toBe(true);
    expect(h2.query.pageCount.value).toBe(2);
    h.scope.stop();
    h2.scope.stop();
  });

  test('取数失败且无行：unavailable 为真（不得显示「该库暂无记录」）', async () => {
    const h = harness(async () => {
      throw new Error('boom');
    });
    await h.query.refresh();
    expect(h.error.value).toBe('boom');
    expect(h.query.entries.value).toHaveLength(0);
    expect(h.query.unavailable.value).toBe(true);
    h.scope.stop();
  });

  test('筛选有生效条件时 hasFilter 为真；clearFilters 全清', async () => {
    const h = harness(async () => response([], 0));
    h.query.statusFilter.value = '2';
    await nextTick();
    expect(h.query.hasFilter.value).toBe(true);
    h.query.searchInput.value = 'dune';
    h.query.clearFilters();
    expect(h.query.hasFilter.value).toBe(false);
    expect(h.query.searchInput.value).toBe('');
    h.scope.stop();
  });

  test('搜索输入经 250ms 防抖才生效，且取首尾空白', async () => {
    const h = harness(async () => response([], 0));
    h.query.searchInput.value = '  dune  ';
    await nextTick();
    expect(h.query.searchText.value).toBe('');
    await new Promise((resolve) => setTimeout(resolve, 320));
    expect(h.query.searchText.value).toBe('dune');
    h.scope.stop();
  });
});
