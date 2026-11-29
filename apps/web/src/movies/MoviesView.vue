<script setup lang="ts">
/**
 * 电影模块主视图（私人豆瓣·电影版）：海报墙 + 过滤（搜索/状态/类型/排序/
 * 标注客户端过滤——ADR-032 仓储注：服务端 markId 过滤属 M5）+ 详情抽屉 +
 * 添加影片 + 标注管理（改名/改色/删除，级联语义由 server 保证）。
 *
 * 视图层只做编排：交互控件全部来自 `@umm/web-ui`（Button/Input/Select/
 * SegmentedControl/Chip/Dialog/EmptyState/Alert），本文件不再手写控件样式。
 */
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useMoviesShortcuts } from './shortcuts';
import MediaHeader from './MediaHeader.vue';
import { useI18n } from '../i18n';
import type {
  MediaEntryResponse,
  MediaLibraryStats,
  MediaSnapshot,
} from '@umm/contracts/api-media';
import type { MarkSummary } from '@umm/contracts/api-marks';
import {
  UiAlert,
  UiButton,
  UiEmptyState,
  UiIcon,
  UiSkeleton,
  pushToast,
  dismissToast,
} from '@umm/web-ui';
import { createMoviesApi, type MoviesApi } from './api';
import { createMockMoviesApi } from './mock';
import { mergeMediaEntries } from './load-more';
import { createRequestGuard } from './request-guard';
import { useMediaDeepLink } from './use-media-deep-link';
import { countActiveFilters, useMediaFilters, type MediaFilters } from './use-media-filters';
import { useMediaClientFilters } from './use-media-client-filters';
import type { CreateMovieForm } from './CreateMovieDialog.vue';
import { createMarkActions } from './mark-actions';
import PosterCard from './PosterCard.vue';
import './movies.css';
import { describeError } from '../error-text';
import { submitCreateEntry } from './create-entry';
import type { PendingCreateOperation } from './create-operation';
import { createDebounced } from './debounce';
import { useDetailSelection } from './use-detail-selection';
import { buildHeroStats, resolveWallEmptyState } from './media-wall-state';
import { useMediaServerFilters } from './use-media-server-filters';
import { createMediaSaveActions } from './media-save-actions';

/**
 * 非首屏需要的重组件一律异步加载：详情抽屉与三个对话框都在用户操作后才出现，
 * 它们各自的 chunk（详情还包含季集浏览器/编辑表单等专属依赖）不占首屏 JS。
 * 异步还不够——挂载点同时用 `v-if` 只在打开/选中时才渲染，否则组件一上屏
 * 就会立刻下载 chunk，拆了体积白拆。加载时组件为空，用户操作后由 Vue 在
 * chunk 就绪时挂载（UiDialog/UiDrawer 的初始焦点逻辑在挂载时照常生效）。
 */
const MovieDetail = defineAsyncComponent(() => import('./MovieDetail.vue'));
const MediaFilterDialog = defineAsyncComponent(() => import('./MediaFilterDialog.vue'));
const CreateMovieDialog = defineAsyncComponent(() => import('./CreateMovieDialog.vue'));
const MarksManageDialog = defineAsyncComponent(() => import('./MarksManageDialog.vue'));

/**
 * 数据源：dev 缺省内存 mock（`VITE_MOVIES_MOCK=0` 切真 API）；构建产物恒走真 server。
 */
const mockMode = import.meta.env.DEV && import.meta.env.VITE_MOVIES_MOCK !== '0';
const api: MoviesApi = mockMode ? createMockMoviesApi() : createMoviesApi();
const { t } = useI18n();
const entries = ref<MediaEntryResponse[]>([]);
const total = ref(0);
/** 全库统计（server/mock 返回，忽略筛选）：hero 摘要的数据源。 */
const libraryStats = ref<MediaLibraryStats | null>(null);
const marks = ref<MarkSummary[]>([]);
const loading = ref(false);
const error = ref('');
/** 搜索与筛选 Modal（页面只保留精简工具栏）。 */
const filterOpen = ref(false);

const filters = reactive<MediaFilters>({
  q: '',
  status: '',
  kind: 'movie',
  sort: 'updated',
  markIds: new Set<string>(),
  genres: new Set<string>(),
  minRating: '',
});

const { selectedId, route, openEntry, closeEntry, updateRoute, restoreDeepLink } = useMediaDeepLink(
  {
    entries,
    filters,
    api,
    reload: () => loadEntries(),
  },
);

const searchInput = ref('');
/** 搜索防抖：必须在卸载时 cancel（切 tab 会真正卸载本组件，见 debounce.ts 注释）。 */
const applySearch = createDebounced<string>((value) => {
  const next = value.trim();
  if (filters.q === next) return;
  filters.q = next;
  void loadEntries();
}, 250);
watch(searchInput, (value) => applySearch(value));
onBeforeUnmount(() => applySearch.cancel());

async function loadMarks(): Promise<void> {
  try {
    marks.value = (await api.fetchMarks()).marks;
  } catch (e: unknown) {
    error.value = describeError(e, t);
  }
}

/** 请求序号守卫：搜索连打时丢弃过期响应（语义在 request-guard.ts，便于单测）。 */
const guard = createRequestGuard();
/** 错误横幅的「重试」：清掉错误后同时重拉标注与影片。 */
function retryLoad(): void {
  error.value = '';
  void loadMarks();
  void loadEntries();
}

/** 单页条数（与 /api/media 的 limit 上限一致）。 */
const PAGE_SIZE = 200;
/** 追加加载中（与首屏 loading 分开，避免整墙骨架闪烁）。 */
const loadingMore = ref(false);
/** 还有没加载完的行（按 total 判断，不靠"本页是否满 200"）。 */
const canLoadMore = computed(
  () => !loading.value && !loadingMore.value && entries.value.length < total.value,
);

/** 标注/题材/评分变化 → 服务端重取（过滤在 SQL 完成，见 use-media-server-filters）。 */
const { markLoaded: markServerFiltersLoaded } = useMediaServerFilters({
  filters,
  reload: () => void loadEntries(),
});

/** `mode='append'` 时保留已加载行并追加下一页（超过 200 部的库此前会被静默截断）。 */
async function loadEntries(mode: 'replace' | 'append' = 'replace'): Promise<void> {
  const ticket = guard.begin();
  if (mode === 'append') loadingMore.value = true;
  else loading.value = true;
  error.value = '';
  try {
    const markIds = [...filters.markIds];
    const genres = [...filters.genres];
    const result = await api.fetchMedia({
      limit: PAGE_SIZE,
      offset: mode === 'append' ? entries.value.length : 0,
      sort: filters.sort,
      ...(filters.q !== '' ? { q: filters.q } : {}),
      ...(filters.status !== '' ? { status: Number(filters.status) } : {}),
      ...(markIds.length > 0 ? { markIds } : {}),
      ...(genres.length > 0 ? { genres } : {}),
      ...(filters.minRating !== '' ? { minRating: Number(filters.minRating) } : {}),
      kind: filters.kind,
    });
    if (!ticket.isCurrent()) return;
    // offset 分页 + 并发写入可能让窗口重叠：按 id 合并（重复项取服务端新版本）
    entries.value =
      mode === 'append' ? mergeMediaEntries(entries.value, result.entries) : result.entries;
    total.value = result.total;
    libraryStats.value = result.stats;
    markServerFiltersLoaded();
  } catch (e: unknown) {
    if (!ticket.isCurrent()) return;
    error.value = describeError(e, t);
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
 * 库里增删改后刷新全库统计：hero 摘要不随筛选变，但**必须随数据变**。
 * 只取 1 行（server 的 stats 是对全表算的）；失败不打断主操作（hero 短暂滞后好过错误横幅）。
 */
async function refreshLibraryStats(): Promise<void> {
  try {
    const result = await api.fetchMedia({ limit: 1 });
    libraryStats.value = result.stats;
  } catch {
    // 统计刷新是非关键路径：保留上一次的值，下一次成功请求会纠正
  }
}

function loadMore(): void {
  if (!canLoadMore.value) return;
  void loadEntries('append');
}

/** `/` 聚焦搜索框（空白处才触发，输入中让位给打字）。 */
/** 打开筛选 Modal；/ 快捷键也走这里。 */
function openFilterDialog(): void {
  filterOpen.value = true;
}

async function focusMovieSearch(): Promise<void> {
  filterOpen.value = true;
  await nextTick();
  document.querySelector<HTMLInputElement>('.mv-filter-dialog input[type="search"]')?.focus();
}

/** 生效筛选维度数（筛选按钮角标；语义与单测在 use-media-filters.ts）。 */
const activeFilterCount = computed(() => countActiveFilters(filters));

const createLabel = computed(() => t('mv.create.open') as string);

// 快捷键：/ 聚焦搜索、n 打开创建；浮层（详情/管理/创建）打开时 n 让位
useMoviesShortcuts({
  focusSearch: focusMovieSearch,
  openCreate: openCreateDialog,
  isOverlayOpen: () =>
    selectedId.value !== null || manageOpen.value || createOpen.value || filterOpen.value,
});

onMounted(() => {
  void loadMarks();
  void loadEntries().then(() => restoreDeepLink());
});

/**
 * 墙上的行 = 服务端过滤结果（标注/题材/评分都在服务端 SQL 里完成）。
 * 曾在此对「已加载页」做客户端过滤：库超过单页时会漏掉未加载的命中项并谎报无匹配。
 */
const visibleEntries = computed(() => entries.value);

const {
  genreOptions,
  genreFilterLabel,
  showRatingFilter,
  ratingOptions,
  toggleGenre,
  clearClientFilters,
} = useMediaClientFilters({
  entries,
  filters,
  t: (key, named) => t(key, named ?? {}) as string,
});

/** 取数失败且没有任何数据：此时不得显示「还没有电影」（谎报空库），要给失败态与重试。 */
const loadFailed = computed(
  () => error.value !== '' && entries.value.length === 0 && !loading.value,
);

/**
 * 空态决策：失败优先；客户端筛选（标注/题材/评分）只作用于**已加载行**，
 * 库超过单页时命中项可能还在未加载页 —— 此时不能说「没有匹配」，
 * 要给「还有 N 条未加载」+ 加载入口（否则用户永远找不到那条）。
 */
const wallEmptyState = computed(() =>
  resolveWallEmptyState({
    failed: loadFailed.value,
    loaded: entries.value.length,
    total: total.value,
    visible: visibleEntries.value.length,
    filters,
    serverFilterActive: filters.q !== '' || filters.status !== '',
  }),
);

/** 选中态 + 编辑回写：编辑后被筛出仍保持抽屉打开（见 use-detail-selection）。 */
const detailSelection = useDetailSelection({
  entries,
  selectedId,
  total,
  filters,
  closeEntry,
  refreshStats: () => void refreshLibraryStats(),
  fetchDetail: (id) => api.fetchMediaDetail(id),
});
const selected = detailSelection.selected;

function toggleMarkFilter(id: string): void {
  const next = new Set(filters.markIds);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  filters.markIds = next;
}

function clearMarkFilter(): void {
  if (filters.markIds.size === 0) return;
  filters.markIds = new Set();
}

function clearAllFilters(): void {
  searchInput.value = '';
  filters.q = '';
  filters.status = '';
  filters.markIds = new Set();
  clearClientFilters();
  void loadEntries();
}

const {
  statusOptions,
  kindOptions,
  sortOptions,
  createKindOptions,
  onKind,
  onStatus,
  onSort,
  onMinRating,
} = useMediaFilters({
  filters,
  t: (key, named) => t(key, named ?? {}),
  reload: () => void loadEntries(),
});

const applyUpdated = detailSelection.applyUpdated;

const { onSaved } = createMediaSaveActions({
  api,
  t: (key, named) => t(key, named ?? {}),
  notify: (message, options) => pushToast(message, options),
  applyUpdated,
});

/** 全库统计优先：搜索/筛选不应把 hero 摘要变成「0 部影片」（格式化见 media-wall-state）。 */
const heroStats = computed(() => buildHeroStats(libraryStats.value, marks.value.length));

// ==================== 添加影片 ====================

const createOpen = ref(false);
const createError = ref('');
const createDefaultKind = ref('movie');
/** 一次创建提交/重试复用的 operationId；关闭或成功即清空。 */
const pendingCreateOperation = ref<PendingCreateOperation | null>(null);

/** 打开创建对话框：清掉上一次的提交错误。 */
function openCreateDialog(): void {
  createError.value = '';
  pendingCreateOperation.value = null;
  createDefaultKind.value = filters.kind;
  createOpen.value = true;
}

function closeCreateDialog(): void {
  createOpen.value = false;
  pendingCreateOperation.value = null;
}
const creating = ref(false);
/** 创建编排依赖（常量复用，submitCreate 保持短小）。 */
const createEntryDeps = {
  api,
  filters,
  getEntries: () => entries.value,
  setEntries: (next: MediaEntryResponse[]) => (entries.value = next),
  bumpTotal: () => (total.value += 1),
  reload: () => loadEntries(),
  getPendingOperation: () => pendingCreateOperation.value,
  setPendingOperation: (pending: PendingCreateOperation | null) =>
    (pendingCreateOperation.value = pending),
} as const;
async function submitCreate(form: CreateMovieForm): Promise<void> {
  if (creating.value) return;
  const { title, providerId } = form;
  if (title === '' || providerId === '') return;
  creating.value = true;
  error.value = '';
  try {
    const { created } = await submitCreateEntry(createEntryDeps, form);
    pushToast(t('mv.toast.created', { title }), { tone: 'success' });
    createOpen.value = false;
    openEntry(created.media.id);
    void refreshLibraryStats();
  } catch (e: unknown) {
    createError.value = describeError(e, t);
  } finally {
    creating.value = false;
  }
}

// ==================== 标注管理 ====================

const manageOpen = ref(false);

const { saveMark, removeMark } = createMarkActions({
  api,
  marks,
  error,
  loadMarks,
  loadEntries,
  t: (key, named) => t(key, named ?? {}),
  notify: (message, options) => pushToast(message, options),
  dismiss: dismissToast,
  onMarkRemoved: (id) => {
    filters.markIds.delete(id);
    filters.markIds = new Set(filters.markIds);
  },
});
</script>

<template>
  <main id="main-content" class="mv-shell" tabindex="-1">
    <div v-if="mockMode" class="mv-mock-ribbon">
      <b>MOCK</b>
      <span>{{ t('mv.mock.banner') }}</span>
    </div>

    <div v-if="error" class="mv-banner-slot">
      <UiAlert tone="error" role="alert">
        <span class="mr-3">{{ error }}</span>
        <UiButton size="sm" variant="secondary" @click="retryLoad()">{{
          t('error.retry')
        }}</UiButton>
      </UiAlert>
    </div>

    <MediaHeader
      :kind="filters.kind"
      :kind-options="kindOptions"
      :hero-stats="heroStats"
      :search-input="searchInput"
      :active-filter-count="activeFilterCount"
      :create-label="createLabel"
      @update:kind="onKind"
      @filter="openFilterDialog()"
      @manage="manageOpen = true"
      @create="openCreateDialog()"
    />

    <!-- 结果数播报：搜索/筛选后读屏能听到条数变化（视觉统计在 hero 区）-->
    <p v-if="!loading" class="sr-only" aria-live="polite">
      {{ t('mv.wall.resultCount', { count: visibleEntries.length }) }}
    </p>

    <!-- 加载骨架 → 内容：淡出淡入（out-in）；时长/曲线走令牌，reduce-motion 由全局兜底 -->
    <Transition
      mode="out-in"
      enter-active-class="mv-fade-enter-active"
      leave-active-class="mv-fade-leave-active"
      enter-from-class="mv-fade-enter-from"
      leave-to-class="mv-fade-leave-to"
    >
      <!-- 加载骨架墙：与 .mv-wall 共享栅格；不渲染任何 .mv-card，加载完成后整体移除 -->
      <div
        v-if="loading && entries.length === 0"
        key="skeleton"
        class="mv-skeleton-wall"
        role="status"
        aria-busy="true"
      >
        <div v-for="n in 14" :key="n" class="mv-skeleton-card" aria-hidden="true">
          <div class="mv-skeleton-poster">
            <UiSkeleton class="h-full" height="100%" rounded="lg" />
          </div>
          <!-- 与 .mv-card .meta 同构（title 19 / sub 15 / marks 18 + gap 3 = 58）：内容替换时不跳高 -->
          <div class="mv-skeleton-meta">
            <UiSkeleton width="85%" height="19px" />
            <UiSkeleton width="55%" height="15px" />
            <UiSkeleton width="40%" height="18px" />
          </div>
        </div>
        <span class="sr-only">{{ t('mv.wall.loading') }}</span>
      </div>
      <UiEmptyState
        v-else-if="visibleEntries.length === 0"
        key="empty"
        :title="t(wallEmptyState.titleKey, { remaining: wallEmptyState.remaining })"
        :hint="t(wallEmptyState.hintKey, { remaining: wallEmptyState.remaining })"
      >
        <template #icon>
          <!-- 视觉锚点：失败=警告，无匹配=放大镜，空库=胶片；装饰性，语义由标题/提示承担 -->
          <UiIcon
            v-if="wallEmptyState.kind === 'error'"
            class="text-muted"
            name="warning"
            :size="28"
            :stroke-width="1.6"
          />
          <UiIcon
            v-else-if="wallEmptyState.kind !== 'empty'"
            class="text-muted"
            name="search-x"
            :size="28"
            :stroke-width="1.6"
          />
          <UiIcon v-else class="text-muted" name="film" :size="28" :stroke-width="1.6" />
        </template>
        <template v-if="wallEmptyState.kind === 'error'" #action>
          <UiButton size="sm" @click="loadEntries()">{{ t('error.retry') }}</UiButton>
        </template>
        <template v-else-if="wallEmptyState.kind === 'filteredPartial'" #action>
          <UiButton size="sm" :loading="loadingMore" @click="loadMore">
            {{ t('mv.wall.loadMore', { shown: entries.length, total }) }}
          </UiButton>
        </template>
        <template v-else-if="wallEmptyState.kind === 'filtered'" #action>
          <UiButton size="sm" @click="clearAllFilters">{{ t('mv.wall.clearFilters') }}</UiButton>
        </template>
      </UiEmptyState>
      <div
        v-else
        key="wall"
        class="mv-wall"
        :aria-busy="loading || loadingMore ? 'true' : undefined"
      >
        <PosterCard
          v-for="(entry, index) in visibleEntries"
          :key="entry.media.id"
          :entry="entry"
          :priority="index < 4"
          :deferred="index >= 12"
          @open="openEntry(entry.media.id)"
        />
      </div>
    </Transition>

    <!-- 超过单页（200）时显示：此前会被静默截断，用户无从得知还有内容 -->
    <div v-if="canLoadMore" class="mv-load-more">
      <UiButton variant="secondary" :loading="loadingMore" @click="loadMore">
        {{ t('mv.wall.loadMore', { shown: entries.length, total }) }}
      </UiButton>
    </div>

    <MovieDetail
      v-if="selected"
      :entry="selected"
      :initial-season-index="route?.seasonIndex"
      :initial-episode-number="route?.episodeNumber"
      @route-change="updateRoute"
      :all-marks="marks"
      :api="api"
      @close="detailSelection.closeDetail()"
      @updated="applyUpdated"
      @saved="onSaved"
      @marks-changed="loadMarks"
    />

    <!-- 搜索与筛选 Modal -->
    <MediaFilterDialog
      v-if="filterOpen"
      :open="filterOpen"
      :filters="filters"
      :search-input="searchInput"
      :status-options="statusOptions"
      :sort-options="sortOptions"
      :genre-options="genreOptions"
      :genre-filter-label="genreFilterLabel"
      :show-rating-filter="showRatingFilter"
      :rating-options="ratingOptions"
      :marks="marks"
      @close="filterOpen = false"
      @update:search-input="searchInput = $event"
      @update:status="onStatus"
      @update:sort="onSort"
      @update:min-rating="onMinRating"
      @toggle-genre="toggleGenre"
      @toggle-mark="toggleMarkFilter"
      @clear-marks="clearMarkFilter"
      @clear-client="clearClientFilters"
    />

    <!-- 添加影片 -->
    <CreateMovieDialog
      v-if="createOpen"
      :initial-kind="createDefaultKind"
      :open="createOpen"
      :creating="creating"
      :kind-options="createKindOptions"
      :error="createError"
      @close="closeCreateDialog"
      @submit="submitCreate"
    />
    <!-- 标注管理 -->
    <MarksManageDialog
      v-if="manageOpen"
      :open="manageOpen"
      :marks="marks"
      @close="manageOpen = false"
      @save="saveMark"
      @remove="removeMark"
    />
  </main>
</template>
