import { expect, test } from '@playwright/test';
import { createRecordDateFormatter, createRecordsViewData } from '@umm/web/records-view';
import type { HealthResponse, StoreSummary } from '@umm/contracts/api';

/**
 * 记录镜像的取数编排与时间格式化（`apps/web/src/records-view.ts`）。
 *
 * 两条回归都值得钉死：
 * 1. 默认电影视图不在首屏请求 /api/stores、/api/records（此前无条件请求）；
 * 2. 首库记录只走 activeStore watch 一条路径（赋值后不得再显式 refresh —— 那是重复请求）。
 */
function makeDeps(options: { view?: string; stores?: StoreSummary[]; activeStore?: string }) {
  const calls = {
    health: 0,
    stores: 0,
    records: 0,
    healthFailure: 0,
    failure: 0,
    clearError: 0,
  };
  const deps = {
    view: { value: options.view ?? 'movies' },
    stores: { value: options.stores ?? [] },
    activeStore: { value: options.activeStore ?? '' },
    health: { value: null as HealthResponse | null },
    fetchHealth: async (): Promise<HealthResponse> => {
      calls.health += 1;
      return { ok: true, schemaVersion: 11, operations: { media: 0, marks: 0 } };
    },
    fetchStores: async (): Promise<{ stores: StoreSummary[] }> => {
      calls.stores += 1;
      return { stores: [{ store: 'douban_movie', count: 3 }] };
    },
    refreshRecords: async (): Promise<void> => {
      calls.records += 1;
    },
    clearError: (): void => {
      calls.clearError += 1;
    },
    onHealthFailure: (): void => {
      calls.healthFailure += 1;
    },
    onFailure: (): void => {
      calls.failure += 1;
    },
  };
  return { deps, calls };
}

test.describe('记录镜像取数编排', () => {
  test('默认电影视图：只取 /health，不预取库列表与记录', async () => {
    const { deps, calls } = makeDeps({ view: 'movies' });
    await createRecordsViewData(deps).bootstrap();
    expect(calls.health).toBe(1);
    expect(deps.health.value?.schemaVersion).toBe(11);
    expect(calls.stores).toBe(0);
    expect(calls.records).toBe(0);
  });

  test('记录视图首屏：库列表一次；首库记录交给 activeStore watch（不重复取）', async () => {
    const { deps, calls } = makeDeps({ view: 'records' });
    await createRecordsViewData(deps).bootstrap();
    expect(calls.stores).toBe(1);
    expect(deps.activeStore.value, '首库被选中').toBe('douban_movie');
    // 关键回归：赋值只触发调用方 watch，工厂自己不得再 refresh
    expect(calls.records, '不重复请求 /api/records').toBe(0);
  });

  test('重试/回到记录视图：已有选择时直接刷新（库列表不重复取）', async () => {
    const { deps, calls } = makeDeps({
      view: 'records',
      stores: [{ store: 'neodb_movie', count: 2 }],
      activeStore: 'neodb_movie',
    });
    await createRecordsViewData(deps).loadRecordsData();
    expect(calls.stores).toBe(0);
    expect(calls.records).toBe(1);
  });

  test('失败路径：健康探针与取数分别走各自的错误回调', async () => {
    const { deps, calls } = makeDeps({ view: 'records' });
    deps.fetchHealth = async () => {
      throw new Error('offline');
    };
    deps.fetchStores = async () => {
      throw new Error('stores 500');
    };
    await createRecordsViewData(deps).bootstrap();
    expect(calls.healthFailure).toBe(1);
    expect(calls.failure).toBe(1);
    expect(calls.records).toBe(0);
  });
});

test.describe('记录表更新时间格式化缓存', () => {
  test('同一 locale 只构造一次 Intl；跨 locale 各构造一次，格式互不串用', () => {
    const built: string[] = [];
    const format = createRecordDateFormatter((locale) => {
      built.push(locale);
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
    });
    const zhFirst = format('zh-CN', '2026-10-09T00:00:00.000Z');
    const zhSecond = format('zh-CN', '2026-10-10T00:00:00.000Z');
    const en = format('en', '2026-10-09T00:00:00.000Z');
    expect(built).toEqual(['zh-CN', 'en']);
    expect(zhFirst).not.toBe('');
    expect(zhSecond).not.toBe('');
    expect(en).not.toBe(zhFirst);
  });

  test('空值/坏值兜底：空 → 破折号；不可解析 → 截取日期部分（不抛错）', () => {
    const format = createRecordDateFormatter(
      () => new Intl.DateTimeFormat('en', { dateStyle: 'medium' }),
    );
    expect(format('en', undefined)).toBe('—');
    expect(format('en', '2026-13-99')).toBe('2026-13-99');
  });
});
