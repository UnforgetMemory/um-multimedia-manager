/**
 * 记录镜像视图的数据装载与时间格式化（从 App.vue 抽出：App 触达 600 行尺寸门禁）。
 *
 * 两件事都刻意做成纯工厂 + 依赖注入，便于单测钉住：
 * 1. 首屏请求预算：`/health` 必取（顶栏徽章）；库列表/记录只在**记录视图**真正需要时取。
 * 2. `/api/records` 只走一条路径：赋 `activeStore` 会触发调用方的 watch，赋值后再显式
 *    refresh 就会把同一个首屏的 /api/records 请求两遍（慢网下两份响应还会竞争 UI）。
 *
 * 时间格式化：`Intl.DateTimeFormat` 构造昂贵（表格每个单元格都会调用）→ 按 locale 缓存。
 */
import type { HealthResponse, StoreSummary } from '@umm/contracts/api';

/** 视图名（与 App 的 View 联合兼容；本模块只关心是否记录视图）。 */
export interface RecordsViewSource {
  readonly view: { readonly value: string };
  readonly stores: { value: StoreSummary[] };
  readonly activeStore: { value: string };
  readonly health: { value: HealthResponse | null };
}

export interface RecordsViewDataDeps extends RecordsViewSource {
  fetchHealth: () => Promise<HealthResponse>;
  fetchStores: () => Promise<{ stores: StoreSummary[] }>;
  /** 取当前库记录（由调用方 watch 驱动的同一函数）。 */
  refreshRecords: () => Promise<void>;
  clearError: () => void;
  onHealthFailure: (error: unknown) => void;
  onFailure: (error: unknown) => void;
}

export interface RecordsViewData {
  /** 首屏/重试共用：健康探针（顶栏徽章需要）；记录视图另配库列表与首库记录。 */
  bootstrap: () => Promise<void>;
  /** 记录视图数据：库列表 + 首库记录（首库记录经 activeStore 触发 watch，不重复取）。 */
  loadRecordsData: () => Promise<void>;
}

/**
 * 记录视图的**数据**编排（不含健康探针）。
 *
 * ADR-062 把记录视图整体搬到 `records/RecordsView.vue` 后，`/health` 归 App（顶栏徽章），
 * 记录视图只关心「库列表 + 首库记录」，因此单独开一个无 health 依赖的工厂：
 * 记录视图挂载时调 `loadRecordsData()` 即可，不必为了取库列表去付一次 health 请求。
 */
export interface RecordsDataDeps {
  readonly stores: { value: StoreSummary[] };
  readonly activeStore: { value: string };
  fetchStores: () => Promise<{ stores: StoreSummary[] }>;
  /** 取当前库记录（由调用方 watch 驱动的同一函数）。 */
  refreshRecords: () => Promise<void>;
  clearError: () => void;
  onFailure: (error: unknown) => void;
}

export interface RecordsData {
  /** 库列表 + 首库记录（首库记录经 activeStore 触发 watch，不重复取）。 */
  loadRecordsData: () => Promise<void>;
}

export function createRecordsData(deps: RecordsDataDeps): RecordsData {
  async function loadRecordsData(): Promise<void> {
    deps.clearError();
    try {
      if (deps.stores.value.length === 0) deps.stores.value = (await deps.fetchStores()).stores;
      const first = deps.stores.value[0];
      if (first && deps.activeStore.value === '') {
        // 单一取数路径：赋值触发调用方 watch([activeStore, …]) → refreshRecords()
        deps.activeStore.value = first.store;
        return;
      }
      // 已有选择（重试 / 回到记录视图）：直接刷新，不再依赖 watcher 赋值
      if (deps.activeStore.value !== '') await deps.refreshRecords();
    } catch (e: unknown) {
      deps.onFailure(e);
    }
  }

  return { loadRecordsData };
}

/**
 * 记录视图 + 健康探针的取数编排（保留给「一个入口同时要 health 与记录」的调用方；
 * 当前 App 与 RecordsView 已拆开，各自只取自己需要的）。
 */
export function createRecordsViewData(deps: RecordsViewDataDeps): RecordsViewData {
  const { loadRecordsData } = createRecordsData(deps);

  async function bootstrap(): Promise<void> {
    deps.clearError();
    try {
      deps.health.value = await deps.fetchHealth();
    } catch (e: unknown) {
      deps.onHealthFailure(e);
    }
    // 默认视图是电影墙：库列表/记录只在真正进入记录视图时取（此前无条件取，首屏白付两份请求）。
    if (deps.view.value === 'records') await loadRecordsData();
  }

  return { bootstrap, loadRecordsData };
}

/** `Intl.DateTimeFormat` 工厂（单测可注入计数替身，断言「每 locale 只构造一次」）。 */
export type DateFormatterFactory = (locale: string) => Intl.DateTimeFormat;

export type RecordDateFormatter = (locale: string, iso: string | undefined) => string;

/** 记录表「更新时间」格式化器：按 locale 缓存 Intl 实例（构造开销大，别每单元格 new）。 */
export function createRecordDateFormatter(
  factory: DateFormatterFactory = (locale) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }),
): RecordDateFormatter {
  const cache = new Map<string, Intl.DateTimeFormat>();
  return (locale, iso) => {
    if (!iso) return '—';
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return iso.slice(0, 10);
    let formatter = cache.get(locale);
    if (!formatter) {
      formatter = factory(locale);
      cache.set(locale, formatter);
    }
    return formatter.format(ms);
  };
}
