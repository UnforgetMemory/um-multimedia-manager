/**
 * 电影墙的库数据装载（ADR-059）。
 *
 * 从 `MoviesView.vue`（≈593 行，贴着 600 行门禁）抽出：列表/总数的取数、追加分页、
 * 全库统计刷新、标注清单、错误横幅与请求序号守卫 —— 约 90 行内聚逻辑。
 *
 * 三条不变量（都曾经出过 bug，现在钉在这里）：
 * 1. **请求序号**：搜索连打/快速切筛选时，慢的旧响应后到会覆盖新结果（`request-guard`）；
 * 2. **追加分页**：`mode='append'` 必须按 id 合并（offset 分页 + 并发写入会让窗口重叠），
 *    且超过单页上限的库此前会被**静默截断**；
 * 3. **失败不当空库**：取数失败且没有行时不得显示「还没有电影」（模板据 `loadFailed` 区分）。
 */
import { computed, ref, type ComputedRef, type Ref } from 'vue';
import type {
  MediaEntryResponse,
  MediaLibraryStats,
  MediaListResponse,
} from '@umm/contracts/api-media';
import type { MarkSummary } from '@umm/contracts/api-marks';
import type { MoviesApi } from './api';
import { mergeMediaEntries } from './load-more';
import { createRequestGuard } from './request-guard';
import type { MediaFilters } from './use-media-filters';

/** 单页条数（与 /api/media 的 limit 上限一致）。 */
export const LIBRARY_PAGE_SIZE = 200;

export type LoadMode = 'replace' | 'append';

export interface MediaLibraryDeps {
  api: MoviesApi;
  /** 筛选对象（reactive）：每次取数都读当前值，调用方不应在取数期间替换它。 */
  filters: MediaFilters;
  /** 顶层错误横幅：与「创建条目」等流程共用同一条展示通道，因此由调用方持有。 */
  error: Ref<string>;
  /** 错误 → 人类可读文案（注入以便单测脱离 i18n）。 */
  describe: (error: unknown) => string;
  pageSize?: number;
}

export interface MediaLibrary {
  entries: Ref<MediaEntryResponse[]>;
  total: Ref<number>;
  libraryStats: Ref<MediaLibraryStats | null>;
  marks: Ref<MarkSummary[]>;
  loading: Ref<boolean>;
  loadingMore: Ref<boolean>;
  canLoadMore: ComputedRef<boolean>;
  /** 取数（`append` 追加下一页）。 */
  loadEntries: (mode?: LoadMode) => Promise<void>;
  loadMore: () => void;
  /** 库里增删改后刷新全库统计（hero 摘要不随筛选变，但必须随数据变）。 */
  refreshStats: () => Promise<void>;
  loadMarks: () => Promise<void>;
  /** 错误横幅的「重试」：清错误后同时重拉标注与影片。 */
  retry: () => void;
  /**
   * 取数成功后的回调（组件用它把「服务端筛选已生效」标记传给 `useMediaServerFilters`）。
   * 用 setter 而不是构造参数，是因为两者互相依赖：筛选器需要 `loadEntries`，取数需要标记函数。
   */
  setLoadedHook: (hook: () => void) => void;
}

export function useMediaLibrary(deps: MediaLibraryDeps): MediaLibrary {
  const pageSize = deps.pageSize ?? LIBRARY_PAGE_SIZE;
  const entries = ref<MediaEntryResponse[]>([]);
  const total = ref(0);
  const libraryStats = ref<MediaLibraryStats | null>(null);
  const marks = ref<MarkSummary[]>([]);
  const loading = ref(false);
  const loadingMore = ref(false);
  const guard = createRequestGuard();
  let onLoaded: () => void = () => {};

  /** 还有没加载完的行（按 total 判断，不靠「本页是否满 N」）。 */
  const canLoadMore = computed(
    () => !loading.value && !loadingMore.value && entries.value.length < total.value,
  );

  function buildQuery(mode: LoadMode): Parameters<MoviesApi['fetchMedia']>[0] {
    const filters = deps.filters;
    const markIds = [...filters.markIds];
    const genres = [...filters.genres];
    return {
      limit: pageSize,
      offset: mode === 'append' ? entries.value.length : 0,
      sort: filters.sort,
      ...(filters.q !== '' ? { q: filters.q } : {}),
      ...(filters.status !== '' ? { status: Number(filters.status) } : {}),
      ...(markIds.length > 0 ? { markIds } : {}),
      ...(genres.length > 0 ? { genres } : {}),
      ...(filters.minRating !== '' ? { minRating: Number(filters.minRating) } : {}),
      ...(filters.platform !== '' ? { platform: filters.platform } : {}),
      ...(filters.year !== '' ? { year: Number(filters.year) } : {}),
      ...(filters.decade !== '' ? { decade: Number(filters.decade) } : {}),
      kind: filters.kind,
    };
  }

  async function loadEntries(mode: LoadMode = 'replace'): Promise<void> {
    const ticket = guard.begin();
    if (mode === 'append') loadingMore.value = true;
    else loading.value = true;
    deps.error.value = '';
    try {
      const result: MediaListResponse = await deps.api.fetchMedia(buildQuery(mode));
      if (!ticket.isCurrent()) return; // 过期响应：丢弃
      // offset 分页 + 并发写入可能让窗口重叠：按 id 合并（重复项取服务端新版本）
      entries.value =
        mode === 'append' ? mergeMediaEntries(entries.value, result.entries) : result.entries;
      total.value = result.total;
      libraryStats.value = result.stats;
      onLoaded();
    } catch (e: unknown) {
      if (!ticket.isCurrent()) return;
      deps.error.value = deps.describe(e);
      if (mode === 'replace') {
        entries.value = [];
        total.value = 0;
        libraryStats.value = null;
      }
    } finally {
      if (ticket.isCurrent()) {
        loading.value = false;
        loadingMore.value = false;
      }
    }
  }

  /**
   * 只取 1 行（server 的 stats 是对全表算的）；失败不打断主操作
   * （hero 短暂滞后好过错误横幅）。
   */
  async function refreshStats(): Promise<void> {
    try {
      const result = await deps.api.fetchMedia({ limit: 1 });
      libraryStats.value = result.stats;
    } catch {
      // 统计刷新是非关键路径：保留上一次的值，下一次成功请求会纠正
    }
  }

  function loadMore(): void {
    if (!canLoadMore.value) return;
    void loadEntries('append');
  }

  async function loadMarks(): Promise<void> {
    try {
      marks.value = (await deps.api.fetchMarks()).marks;
    } catch (e: unknown) {
      deps.error.value = deps.describe(e);
    }
  }

  function retry(): void {
    deps.error.value = '';
    void loadMarks();
    void loadEntries();
  }

  return {
    entries,
    total,
    libraryStats,
    marks,
    loading,
    loadingMore,
    canLoadMore,
    loadEntries,
    loadMore,
    refreshStats,
    loadMarks,
    retry,
    setLoadedHook: (hook) => {
      onLoaded = hook;
    },
  };
}
