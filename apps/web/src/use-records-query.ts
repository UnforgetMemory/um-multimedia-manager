/**
 * 记录镜像的查询状态机（ADR-057）。
 *
 * 从 `App.vue` 抽出：App 是唯一还在尺寸门禁边缘（≈598/600 行）的顶层文件，而记录视图的
 * 筛选 + 分页 + 取数逻辑是完全内聚的一整块（约 150 行），抽走它同时收回两件事：
 *
 * 1. **单一取数路径**：换库 / 改筛选 / 翻页 / 数据变少回退，全部收敛到 `refreshRecords()`；
 * 2. **过期响应防护**：快速切换库时，慢的旧响应后到会覆盖新数据（实测：侧栏已是 douban
 *    但表格显示 neodb 的行），因此每次请求领一个 ticket，只接受最新一次的结果。
 *
 * 依赖注入而不是直接 import api：单测可以用假 fetch 钉住「过期响应被丢弃」「偏移越界回退」
 * 这两个只在竞态下才出现的分支（见 `apps/extension/tests/unit/web/web-records-query.spec.ts`）。
 */
import { computed, onScopeDispose, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { ListRecordsQuery, ListRecordsResponse, StoreSummary } from '@umm/contracts/api';
import { createRequestGuard } from './movies/request-guard';

/** 记录表每页条数（与 server 的 limit 上限无关，纯 UI 分页粒度）。 */
export const RECORDS_PAGE_SIZE = 50;

/** 搜索输入 → 生效搜索词的防抖窗口（毫秒）。 */
const SEARCH_DEBOUNCE_MS = 250;

export type RecordsStatusFilter = '' | '0' | '1' | '2' | '3';

export interface RecordsQueryDeps {
  /** 当前库（空串 = 尚未选择）。变化时清空偏移并重新取数。 */
  activeStore: Ref<string>;
  /** 库列表（只为「未筛选时的总数兜底」取 count；数据由 App 的 bootstrap 装载）。 */
  stores: Ref<StoreSummary[]>;
  /** 顶层错误横幅：与 bootstrap 的健康探针失败共用同一条展示通道。 */
  error: Ref<string>;
  fetchRecords: (query: ListRecordsQuery) => Promise<ListRecordsResponse>;
  /** 错误 → 人类可读文案（App 侧注入，保持 i18n 口径一致）。 */
  describe: (error: unknown) => string;
  pageSize?: number;
}

export interface RecordsQuery {
  statusFilter: Ref<RecordsStatusFilter>;
  searchInput: Ref<string>;
  searchText: Ref<string>;
  offset: Ref<number>;
  entries: Ref<ListRecordsResponse['entries']>;
  loading: Ref<boolean>;
  filteredTotal: Ref<number | null>;
  pageSize: number;
  /** 「N 条」/ 页数 / 下一页的共同依据：筛选后不能拿整库总数算页数。 */
  effectiveTotal: ComputedRef<number>;
  pageCount: ComputedRef<number>;
  currentPage: ComputedRef<number>;
  canPrev: ComputedRef<boolean>;
  canNext: ComputedRef<boolean>;
  hasFilter: ComputedRef<boolean>;
  /** 取数失败且没有任何行：表格不得把「取不到」显示成「该库暂无记录」。 */
  unavailable: ComputedRef<boolean>;
  refresh: () => Promise<void>;
  clearFilters: () => void;
  jumpToPage: (nextOffset: number) => void;
}

export function useRecordsQuery(deps: RecordsQueryDeps): RecordsQuery {
  const pageSize = deps.pageSize ?? RECORDS_PAGE_SIZE;
  const statusFilter = ref<RecordsStatusFilter>('');
  const searchInput = ref('');
  const searchText = ref('');
  const offset = ref(0);
  const entries = ref<ListRecordsResponse['entries']>([]);
  const loading = ref(false);
  const filteredTotal = ref<number | null>(null);
  /** 表格里数据所属的库：换库时必须先清空，否则会短暂展示「另一个库」的行。 */
  const renderedStore = ref('');

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  watch(searchInput, (value) => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchText.value = value.trim();
    }, SEARCH_DEBOUNCE_MS);
  });
  // `onScopeDispose` 在组件 setup 与独立 `effectScope`（单测）里都成立；
  // `onUnmounted` 在 effectScope 中只会告警，单测就不敢用真实作用域。
  onScopeDispose(() => {
    if (searchTimer) clearTimeout(searchTimer);
  });

  const storeTotal = computed(() => {
    const found = deps.stores.value.find((item) => item.store === deps.activeStore.value);
    return found?.count ?? 0;
  });
  const effectiveTotal = computed(() => filteredTotal.value ?? storeTotal.value);
  const pageCount = computed(() => Math.max(1, Math.ceil(effectiveTotal.value / pageSize)));
  const canPrev = computed(() => offset.value > 0);
  /**
   * 下一页的判据必须用「总数」：若只用 `entries.length === pageSize`，当总数恰为整页时
   * 最后一页仍会启用下一页（实测 50 条 → 可翻到「第 2 / 1 页」）。总数未知时回退旧判据。
   */
  const canNext = computed(() =>
    effectiveTotal.value > 0
      ? offset.value + pageSize < effectiveTotal.value
      : entries.value.length === pageSize,
  );
  /** 页码夹到总页数内：偏移超界时不得出现「第 2 / 1 页」。 */
  const currentPage = computed(() =>
    Math.min(Math.floor(offset.value / pageSize) + 1, pageCount.value),
  );
  const hasFilter = computed(() => statusFilter.value !== '' || searchText.value !== '');
  const unavailable = computed(
    () => deps.error.value !== '' && entries.value.length === 0 && !loading.value,
  );

  const guard = createRequestGuard();

  async function refresh(): Promise<void> {
    if (!deps.activeStore.value) return;
    const targetStore = deps.activeStore.value;
    const ticket = guard.begin();
    // 换库 ⇒ 旧行不再属于当前选择：先清空，表格才会显示「加载中…」而不是上一个库的数据
    if (renderedStore.value !== targetStore) entries.value = [];
    loading.value = true;
    deps.error.value = '';
    try {
      const query: ListRecordsQuery = { store: targetStore, limit: pageSize, offset: offset.value };
      if (statusFilter.value !== '') query.status = Number(statusFilter.value);
      if (searchText.value !== '') query.q = searchText.value;
      const result = await deps.fetchRecords(query);
      if (!ticket.isCurrent()) return; // 过期响应：丢弃
      // 旧 server 无 total 时回退「本页条数」（分页降级为按页判断）
      const total = typeof result.total === 'number' ? result.total : result.entries.length;
      // 数据变少（外部 sync 删行 / 筛选变化）导致当前偏移越界：回到最后一个有数据的页，
      // 否则会停在「第 1 / 1 页」却显示「该库暂无记录」的矛盾状态（实测）。
      if (offset.value > 0 && offset.value >= Math.max(1, total)) {
        offset.value = Math.floor(Math.max(0, total - 1) / pageSize) * pageSize;
        void refresh();
        return;
      }
      entries.value = result.entries;
      filteredTotal.value = total;
      renderedStore.value = targetStore;
    } catch (e: unknown) {
      if (!ticket.isCurrent()) return;
      deps.error.value = deps.describe(e);
      entries.value = [];
      renderedStore.value = '';
      filteredTotal.value = null;
    } finally {
      // 只有最新请求才有资格结束 loading，避免旧请求提前撤销加载态
      if (ticket.isCurrent()) loading.value = false;
    }
  }

  /** 一键清空筛选（搜索框同步清空；searchText 变化会触发下面的 watch 重新取数）。 */
  function clearFilters(): void {
    searchInput.value = '';
    searchText.value = '';
    statusFilter.value = '';
  }

  /** 首/尾页跳转：夹到合法区间后重新取数（页码按钮与 @prev/@next 共用同一取数路径）。 */
  function jumpToPage(nextOffset: number): void {
    const maxOffset = (pageCount.value - 1) * pageSize;
    offset.value = Math.min(Math.max(0, nextOffset), maxOffset);
    void refresh();
  }

  watch([deps.activeStore, statusFilter, searchText], () => {
    offset.value = 0;
    void refresh();
  });

  return {
    statusFilter,
    searchInput,
    searchText,
    offset,
    entries,
    loading,
    filteredTotal,
    pageSize,
    effectiveTotal,
    pageCount,
    currentPage,
    canPrev,
    canNext,
    hasFilter,
    unavailable,
    refresh,
    clearFilters,
    jumpToPage,
  };
}
