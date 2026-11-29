<script setup lang="ts">
/**
 * 本地库浏览（Phase 6）：库导航（/api/stores）+ 记录表（/api/records，状态过滤/搜索/分页）+ 详情面板。
 * 只读；数据即镜像内容（title/poster 等元数据属后续波次）。界面三语：zh-CN / zh-TW / en。
 */
import {
  computed,
  defineAsyncComponent,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type Component,
} from 'vue';
import { isSearchShortcut } from './keyboard';
import { useI18n } from './i18n';
import AppTopbar from './AppTopbar.vue';
import type {
  HealthResponse,
  ListRecordsQuery,
  ListRecordsResponse,
  StoreSummary,
} from '@umm/contracts/api';
import { api } from './api';
import { collectStoreExport, exportFileName, EXPORT_PAGE_SIZE } from './export';
import { downloadJson } from './download';
import { loadStoredView, storeView } from './view';
import { storeLocale, type WebLocale } from './locales';
import { createRecordDateFormatter, createRecordsViewData } from './records-view';
import { applyTheme, loadStoredTheme, storeTheme, type ThemePref } from './theme';
import MoviesView from './movies/MoviesView.vue';
import { parseMediaHash, replaceMediaHash } from './movies/media-route';
import { createRequestGuard } from './movies/request-guard';
import { describeError } from './error-text';
import { safeRecordUrl } from './url-safety';
import {
  UiAlert,
  UiBadge,
  UiButton,
  UiInput,
  UiPagination,
  UiSelect,
  UiSideNav,
  UiTable,
  UiToaster,
  type NavItem,
  type SideNavItem,
  type TableColumn,
  type TableRow,
  pushToast,
} from '@umm/web-ui';

const { t, locale } = useI18n();

/**
 * 语言切换必须同步 <html lang>：读屏用哪种语音、字体回退与断行规则都看它。
 * 只改 vue-i18n 的 locale 而不改 lang，英文界面会被中文语音朗读。
 */
const PAGE_SIZE = 50;

/** 组件画廊只在 dev 暴露（构建产物不含该入口导航）。 */
const showGallery = import.meta.env.DEV;

/**
 * 组件画廊的组件本体也是 dev-only：dev 下异步加载（点 tab 才下载 chunk）；
 * 生产构建中 `import.meta.env.DEV` 折叠为 false，整个三元分支（连同动态 import）
 * 被摇掉，产物不残留画廊及其专属依赖。占位组件让类型仍是合法的 Component。
 */
const GalleryView: Component = import.meta.env.DEV
  ? defineAsyncComponent(() => import('./ui-gallery/GalleryView.vue'))
  : { render: () => null };

/** 记录详情是用户点行才需要的浮层：异步加载，并且只在有选中记录时挂载。 */
const RecordDetailDialog = defineAsyncComponent(() => import('./RecordDetailDialog.vue'));

/** 顶层视图：记录镜像（只读工具面）/ 我的电影（ADR-032 私人影院面）/ 组件画廊（dev）。 */
type View = 'records' | 'movies' | 'gallery';
// 视图偏好与语言/主题同样持久化：上次停在哪就回到哪（gallery 不记忆，见 view.ts）
const initialMediaRoute =
  typeof window === 'undefined' ? null : parseMediaHash(window.location.hash);
const view = ref<View>(initialMediaRoute ? 'movies' : (loadStoredView() ?? 'movies'));

/** 当前视图的标题键（导航、main 的 h2、document.title 共用同一来源）。 */
const viewTitle = computed(() => {
  if (view.value === 'records') return t('nav.records');
  if (view.value === 'gallery') return t('nav.gallery');
  return t('nav.movies');
});

watch(
  [locale, viewTitle],
  ([value]) => {
    const doc = globalThis.document;
    if (!doc) return;
    doc.documentElement.lang = value;
    // 标签页标题随语言与视图走：所有视图都叫同一个名字不利于区分（WCAG 2.4.2）
    doc.title = `${viewTitle.value} · ${t('app.title')}`;
  },
  { immediate: true },
);

/** 顶栏视图切换项：组件画廊只在 dev 暴露。 */

const navItems = computed<NavItem[]>(() => {
  const items: NavItem[] = [
    { value: 'movies', label: t('nav.movies') },
    { value: 'records', label: t('nav.records') },
  ];
  if (showGallery) items.push({ value: 'gallery', label: t('nav.gallery') });
  return items;
});

/** UiNav 的 model 是 string；这里收窄回视图联合类型（类型门禁友好）。 */
function setView(value: string): void {
  if (value !== 'movies' && typeof window !== 'undefined' && parseMediaHash(window.location.hash)) {
    replaceMediaHash(null);
  }
  view.value = value as View;
}

const health = ref<HealthResponse | null>(null);
const stores = ref<StoreSummary[]>([]);
const activeStore = ref('');

/** 侧栏数据：库名 + 条数（UiSideNav 只认 value/label/count）。 */
const storeItems = computed<SideNavItem[]>(() =>
  stores.value.map((item) => ({ value: item.store, label: item.store, count: item.count })),
);
const statusFilter = ref<'' | '0' | '1' | '2' | '3'>('');
const searchInput = ref('');
const searchText = ref('');
const offset = ref(0);
const entries = ref<ListRecordsResponse['entries']>([]);
const selected = ref<ListRecordsResponse['entries'][number] | null>(null);
const loading = ref(false);
const exporting = ref(false);
const error = ref('');

let searchTimer: ReturnType<typeof setTimeout> | undefined;

watch(searchInput, (value) => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchText.value = value.trim();
  }, 250);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onSearchShortcut);
  if (searchTimer) clearTimeout(searchTimer);
  themeMedia?.removeEventListener('change', onSystemThemeChange);
});

const themePref = ref<ThemePref>(loadStoredTheme());

function changeTheme(value: string): void {
  const pref = value as ThemePref;
  themePref.value = pref;
  storeTheme(pref);
  applyTheme(pref);
}

let themeMedia: MediaQueryList | undefined;
function onSystemThemeChange(): void {
  if (themePref.value === 'auto') applyTheme('auto');
}

function changeLocale(value: string): void {
  const next = value as WebLocale;
  locale.value = next;
  storeLocale(next);
}

function statusLabel(code: number): string {
  if (code === 0) return t('status.none');
  if (code === 1) return t('status.wish');
  if (code === 2) return t('status.done');
  if (code === 3) return t('status.doing');
  return String(code);
}

type RecordEntry = ListRecordsResponse['entries'][number];

/** UiTable 行载荷是 Record<string, unknown>；在插槽/回填选中项时收窄回记录条目。 */
function asEntry(row: TableRow): RecordEntry {
  return row as unknown as RecordEntry;
}

/** 表格/详情里的记录 URL：非 http(s) 一律不渲染成链接。 */
function safeUrlOf(url: string | null | undefined): string | null {
  return safeRecordUrl(url);
}

/** UiTable 的 rows 是通用记录；嵌套 record 由 cell-* 插槽读取。 */
const tableRows = computed(() => entries.value as unknown as TableRow[]);

/** 记录镜像表头（列 key 与 cell-<key> 插槽一一对应）。 */
const recordColumns = computed<TableColumn[]>(() => [
  { key: 'key', label: t('table.key'), mono: true, rowHeader: true },
  { key: 'status', label: t('table.status'), nowrap: true },
  // 评分是数值列：右对齐 + tabular-nums，纵向扫读时数字位对齐
  { key: 'rating', label: t('table.rating'), align: 'right', nowrap: true },
  { key: 'updated', label: t('table.updated'), nowrap: true },
  { key: 'link', label: t('table.link'), nowrap: true },
]);

function openRecord(row: TableRow): void {
  selected.value = asEntry(row);
}

/** 记录镜像状态过滤（UiSelect 的 options 形态）。 */
const statusOptions = computed(() => [
  { value: '', label: t('filter.all') },
  { value: '0', label: t('status.none') },
  { value: '1', label: t('status.wish') },
  { value: '2', label: t('status.done') },
  { value: '3', label: t('status.doing') },
]);

const storeCounts = computed(() => new Map(stores.value.map((s) => [s.store, s.count])));
/** 侧栏计数（整库总数，不受筛选影响）——只用于侧栏与「未筛选时的兜底」。 */
const storeTotal = computed(() => storeCounts.value.get(activeStore.value) ?? 0);
/** 服务端返回的**当前查询**总条数（含 status/q 过滤）；未取到前为 null。 */
const filteredTotal = ref<number | null>(null);
/** 「N 条」/页数/下一页都以此为准：筛选后不能再拿整库总数算页数。 */
const effectiveTotal = computed(() => filteredTotal.value ?? storeTotal.value);
const storePageCount = computed(() => Math.max(1, Math.ceil(effectiveTotal.value / PAGE_SIZE)));
const canPrev = computed(() => offset.value > 0);
/**
 * 下一页的判据必须用「总数」：若只用 `entries.length === PAGE_SIZE`，当总数恰为整页时
 * 最后一页仍会启用下一页（实测 50 条 → 可翻到「第 2 / 1 页」）。总数未知时回退旧判据。
 */
const canNext = computed(() =>
  effectiveTotal.value > 0
    ? offset.value + PAGE_SIZE < effectiveTotal.value
    : entries.value.length === PAGE_SIZE,
);
/** 页码夹到总页数内：偏移超界时不得出现「第 2 / 1 页」。 */
const currentPage = computed(() =>
  Math.min(Math.floor(offset.value / PAGE_SIZE) + 1, storePageCount.value),
);
/** 表格里数据所属的库：换库时必须先清空，否则会短暂展示"另一个库"的行（且 loading 行被隐藏）。 */
const renderedStore = ref('');

/**
 * 请求序号：快速切换库/筛选时，**慢的旧响应后到**会覆盖新数据（实测：切 neodb→douban，
 * 侧栏已是 douban 但表格显示 neodb 的行）。只接受最后一次发起请求的结果。
 *
 * 语义与单测见 `movies/request-guard.ts`（电影墙的搜索连打用的是同一个模块）。
 */
const recordsGuard = createRequestGuard();

async function refreshRecords(): Promise<void> {
  if (!activeStore.value) return;
  const targetStore = activeStore.value;
  const ticket = recordsGuard.begin();
  // 换库 ⇒ 旧行不再属于当前选择：先清空，UiTable 才会显示「加载中…」而不是上一个库的数据
  if (renderedStore.value !== targetStore) entries.value = [];
  loading.value = true;
  error.value = '';
  try {
    const query: ListRecordsQuery = {
      store: targetStore,
      limit: PAGE_SIZE,
      offset: offset.value,
    };
    if (statusFilter.value !== '') query.status = Number(statusFilter.value);
    if (searchText.value !== '') query.q = searchText.value;
    const result = await api.fetchRecords(query);
    if (!ticket.isCurrent()) return; // 过期响应：丢弃
    // 旧 server 无 total 时回退「本页条数」（分页降级为按页判断）
    const total = typeof result.total === 'number' ? result.total : result.entries.length;
    // 数据变少（外部 sync 删行 / 筛选变化）导致当前偏移越界：回到最后一个有数据的页，
    // 否则会停在「第 1 / 1 页」却显示「该库暂无记录」的矛盾状态（实测）。
    if (offset.value > 0 && offset.value >= Math.max(1, total)) {
      offset.value = Math.floor(Math.max(0, total - 1) / PAGE_SIZE) * PAGE_SIZE;
      void refreshRecords();
      return;
    }
    entries.value = result.entries;
    filteredTotal.value = total;
    renderedStore.value = targetStore;
  } catch (e: unknown) {
    if (!ticket.isCurrent()) return;
    error.value = describeError(e, t);
    entries.value = [];
    renderedStore.value = '';
    filteredTotal.value = null;
  } finally {
    // 只有最新请求才有资格结束 loading，避免旧请求提前撤销加载态
    if (ticket.isCurrent()) loading.value = false;
  }
}

/** 记录筛选是否有生效条件（空态据此决定是否给「清除筛选」）。 */
const hasRecordFilter = computed(() => statusFilter.value !== '' || searchText.value !== '');

/** 一键清空记录筛选（搜索框同步清空，再重新取数）。 */
function clearRecordFilters(): void {
  searchInput.value = '';
  searchText.value = '';
  statusFilter.value = '';
}

/** 首/尾页跳转：夹到合法区间后重新取数（页码按钮与 @prev/@next 共用同一取数路径）。 */
function onPageJump(nextOffset: number): void {
  const maxOffset = (storePageCount.value - 1) * PAGE_SIZE;
  offset.value = Math.min(Math.max(0, nextOffset), maxOffset);
  void refreshRecords();
}

watch([activeStore, statusFilter, searchText], () => {
  offset.value = 0;
  void refreshRecords();
});

/** 取数失败且没有任何行：表格不得显示「该库暂无记录」（把取不到说成没有）。 */
const recordsUnavailable = computed(
  () => error.value !== '' && entries.value.length === 0 && !loading.value,
);

/** 记录视图取数编排（/health 必取；库列表/记录只在记录视图需要时取；记录只取一次）。 */
const { bootstrap, loadRecordsData } = createRecordsViewData({
  view,
  stores,
  activeStore,
  health,
  fetchHealth: () => api.fetchHealth(),
  fetchStores: () => api.fetchStores(),
  refreshRecords,
  clearError: () => {
    error.value = '';
  },
  onHealthFailure: (e) => {
    error.value = t('error.unreachable', { message: e instanceof Error ? e.message : String(e) });
  },
  onFailure: (e) => {
    error.value = describeError(e, t);
  },
});

/**
 * 视图切换：记录视图首次进入（或上次取数失败）时才取数——默认电影视图不付这份请求。
 * 放在数据编排之后：回调里引用 `loadRecordsData` 不需要靠提升。
 */
watch(view, (value) => {
  if (value !== 'gallery') storeView(value);
  if (value === 'records' && stores.value.length === 0) void loadRecordsData();
});

/** `/` 聚焦记录镜像的搜索框（输入中让位给打字）。 */
function focusRecordSearch(): void {
  document.querySelector<HTMLInputElement>('.filters input[type="search"]')?.focus();
}

/** 记录视图的 / 快捷键；电影视图由 MoviesView 自己处理（避免双处理/焦点抖动）。 */
function onSearchShortcut(event: KeyboardEvent): void {
  if (view.value !== 'records') return;
  if (!isSearchShortcut(event)) return;
  event.preventDefault();
  focusRecordSearch();
}

onMounted(async () => {
  window.addEventListener('keydown', onSearchShortcut);
  themeMedia = matchMedia('(prefers-color-scheme: dark)');
  themeMedia.addEventListener('change', onSystemThemeChange);
  await bootstrap();
});

/** 记录表「更新时间」（与详情同口径；Intl 实例按 locale 缓存复用，见 records-view.ts）。 */
const formatRecordDate = createRecordDateFormatter();
function formatDate(iso: string | undefined): string {
  return formatRecordDate(locale.value, iso);
}

/** 整库导出（JSON，无损；载荷可反向喂 ingest 复放）。 */
async function exportStore(): Promise<void> {
  if (!activeStore.value || exporting.value) return;
  exporting.value = true;
  error.value = '';
  try {
    const store = activeStore.value;
    const payload = await collectStoreExport(store, async (offset) => {
      return (await api.fetchRecords({ store, limit: EXPORT_PAGE_SIZE, offset })).entries;
    });
    // 下载与 Blob URL 释放的时序由 download.ts 统一处理（立即 revoke 会让部分浏览器下不到数据）。
    downloadJson(payload, exportFileName(store, payload.exportedAt));
    pushToast(t('export.done', { count: payload.count }), { tone: 'success' });
  } catch (e: unknown) {
    error.value = describeError(e, t);
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <div class="shell" :class="{ 'shell--wide': view === 'movies' }">
    <a class="skip-link" href="#main-content">{{ t('a11y.skip') }}</a>

    <AppTopbar
      :view="view"
      :nav-items="navItems"
      :health="health"
      :locale="locale"
      :theme-pref="themePref"
      @update:view="setView"
      @update:locale="changeLocale"
      @update:theme="changeTheme"
    />

    <template v-if="view === 'records'">
      <UiAlert v-if="error" tone="error" class="mb-4">
        <span class="mr-3">{{ error }}</span>
        <UiButton size="sm" variant="secondary" @click="bootstrap()">{{
          t('error.retry')
        }}</UiButton>
      </UiAlert>

      <div class="layout">
        <!-- 空态提示只在「确知为空」时出现：取数失败由横幅如实上报，不得谎报镜像为空 -->
        <UiSideNav
          v-model="activeStore"
          class="stores"
          :items="storeItems"
          :label="t('stores.label')"
          :empty-text="stores.length === 0 && !error ? t('stores.empty') : ''"
        />

        <main id="main-content" class="records" tabindex="-1">
          <header class="records-head">
            <h2 class="records-title">{{ t('nav.records') }}</h2>
            <p class="records-lead">{{ t('records.lead') }}</p>
          </header>
          <div class="filters">
            <label class="filter-field">
              {{ t('filter.status') }}
              <UiSelect
                v-model="statusFilter"
                :options="statusOptions"
                shape="box"
                class="filter-select"
              />
            </label>
            <label class="filter-field">
              {{ t('filter.search') }}
              <UiInput
                v-model="searchInput"
                clearable
                :clear-label="t('common.clear')"
                type="search"
                shape="pill"
                :placeholder="t('filter.searchPlaceholder')"
                :aria-label="t('filter.search')"
                aria-keyshortcuts="/"
                class="filter-search"
              />
            </label>
            <span class="muted">{{
              recordsUnavailable
                ? '—'
                : activeStore
                  ? t('filter.count', { count: effectiveTotal })
                  : t('filter.pickStore')
            }}</span>
            <UiButton
              class="export-btn"
              :disabled="!activeStore || exporting"
              :loading="exporting"
              @click="exportStore"
            >
              {{ exporting ? t('export.busy') : t('export.button') }}
            </UiButton>
          </div>

          <UiTable
            :columns="recordColumns"
            :rows="tableRows"
            row-key="key"
            :selected-key="selected?.key"
            :loading="loading"
            :loading-rows="8"
            :loading-text="t('table.loading')"
            :aria-label="t('table.ariaLabel')"
            :scroll-hint="t('table.scrollHint')"
            @row-click="openRecord"
          >
            <template #empty>
              {{ recordsUnavailable ? t('records.loadError') : t('table.empty') }}
              <UiButton
                v-if="hasRecordFilter"
                class="ml-3 align-middle"
                size="sm"
                @click="clearRecordFilters"
              >
                {{ t('table.clearFilters') }}
              </UiButton>
              <UiButton
                v-if="recordsUnavailable"
                class="ml-3 align-middle"
                size="sm"
                @click="bootstrap()"
              >
                {{ t('error.retry') }}
              </UiButton>
            </template>
            <template #cell-key="{ row }">
              <span class="mono">{{ asEntry(row).key }}</span>
            </template>
            <template #cell-status="{ row }">
              <UiBadge :status="asEntry(row).record.status">
                {{ statusLabel(asEntry(row).record.status) }}
              </UiBadge>
            </template>
            <template #cell-rating="{ row }">
              {{ asEntry(row).record.rating > 0 ? `${asEntry(row).record.rating}/10` : '—' }}
            </template>
            <template #cell-updated="{ row }">
              <span class="muted">{{ formatDate(asEntry(row).record.updatedAt) }}</span>
            </template>
            <template #cell-link="{ row }">
              <!-- 每行都是「打开」：无障碍名补上记录键，读屏链接列表里能区分目标 -->
              <a
                v-if="safeUrlOf(asEntry(row).record.url)"
                :href="safeUrlOf(asEntry(row).record.url) ?? undefined"
                target="_blank"
                rel="noreferrer"
                :aria-label="t('table.openLabel', { key: asEntry(row).key })"
                @click.stop
              >
                {{ t('table.open') }}
              </a>
              <span v-else class="muted">—</span>
            </template>
          </UiTable>

          <!-- 结果数播报：筛选/翻页后读屏能听到条数变化 -->
          <p v-if="!loading" class="sr-only" aria-live="polite">
            {{ t('table.resultCount', { count: effectiveTotal }) }}
          </p>

          <UiPagination
            :offset="offset"
            :limit="PAGE_SIZE"
            :has-prev="canPrev"
            :has-next="canNext"
            :total="effectiveTotal"
            :page-text="t('pager.pageOf', { page: currentPage, count: storePageCount })"
            :jumpable="storePageCount > 1"
            :jump-label="t('pager.jumpTo')"
            :jump-range-label="t('pager.range')"
            @jump="onPageJump"
            :loading="loading"
            :prev-label="t('pager.prev')"
            :next-label="t('pager.next')"
            :first-label="t('pager.first')"
            :last-label="t('pager.last')"
            :status-label="t('pager.offset', { offset })"
            :loading-label="t('pager.loading')"
            :aria-label="t('pager.ariaLabel')"
            @prev="onPageJump(offset - PAGE_SIZE)"
            @next="onPageJump(offset + PAGE_SIZE)"
            @first="onPageJump(0)"
            @last="onPageJump((storePageCount - 1) * PAGE_SIZE)"
          />
        </main>
      </div>

      <RecordDetailDialog v-if="selected" :record="selected" @close="selected = null" />
    </template>

    <GalleryView v-else-if="showGallery && view === 'gallery'" />
    <MoviesView v-else />
    <!-- Toast 宿主挂在 body 级：模态浮层把 #app 置 inert 时，toast 上的行动按钮仍可点 -->
    <Teleport to="body">
      <UiToaster :close-label="t('toast.close')" />
    </Teleport>
  </div>
</template>
