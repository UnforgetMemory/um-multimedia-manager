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
import type { MediaEntryResponse, MediaSnapshot } from '@umm/contracts/api-media';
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
import { useMediaDeepLink } from './use-media-deep-link';
import {
  countActiveFilters,
  type MediaPresetEmits,
  type MediaPresetProps,
  useMediaFilters,
  watchMediaPresets,
  type MediaFilters,
} from './use-media-filters';
import { useMediaClientFilters } from './use-media-client-filters';
import type { CreateMovieForm } from './CreateMovieDialog.vue';
import { createMarkActions } from './mark-actions';
import PosterCard from './PosterCard.vue';
import './movies.css';
import { describeError } from '../error-text';
import { submitCreateEntry } from './create-entry';
import type { PendingCreateOperation } from './create-operation';
const props = defineProps<MediaPresetProps>();
const emit = defineEmits<MediaPresetEmits>();
import { createDebounced } from './debounce';
import { useDetailSelection } from './use-detail-selection';
import { buildHeroStats, resolveWallEmptyState } from './media-wall-state';
import { useMediaLibrary } from './use-media-library';
import { useMediaServerFilters } from './use-media-server-filters';
import { createMediaSaveActions } from './media-save-actions';

/** 详情/对话框按需异步加载，且 v-if 只在打开时渲染，避免首屏下载 chunk。 */
const MovieDetail = defineAsyncComponent(() => import('./MovieDetail.vue'));
const MediaFilterDialog = defineAsyncComponent(() => import('./MediaFilterDialog.vue'));
const CreateMovieDialog = defineAsyncComponent(() => import('./CreateMovieDialog.vue'));
const MarksManageDialog = defineAsyncComponent(() => import('./MarksManageDialog.vue'));

/** 数据源：dev 默认 mock，`VITE_MOVIES_MOCK=0` 和生产构建走真 server。 */
const mockMode = import.meta.env.DEV && import.meta.env.VITE_MOVIES_MOCK !== '0';
const api: MoviesApi = mockMode ? createMockMoviesApi() : createMoviesApi();
const { t } = useI18n();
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
  platform: '',
  year: '',
  decade: '',
});

/** 库装载（ADR-059）：分页、统计、标注与请求序号守卫。 */
const {
  entries,
  total,
  libraryStats,
  marks,
  loading,
  loadingMore,
  canLoadMore,
  loadEntries,
  loadMore,
  refreshStats: refreshLibraryStats,
  loadMarks,
  retry: retryLoad,
  setLoadedHook,
} = useMediaLibrary({
  api,
  filters,
  error,
  describe: (e) => describeError(e, t),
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

const { markLoaded: markServerFiltersLoaded } = useMediaServerFilters({
  filters,
  reload: () => void loadEntries(),
});

/** 服务端筛选生效标记：取数成功后由库模块回调（避免两者循环依赖）。 */
setLoadedHook(markServerFiltersLoaded);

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
  genreFilterLabel,
  showRatingFilter,
  ratingOptions,
  toggleGenre,
  clearClientFilters,
  clearPlatformFilter,
} = useMediaClientFilters({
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
  onYear,
  onDecade,
} = useMediaFilters({
  filters,
  t: (key, named) => t(key, named ?? {}),
  reload: () => void loadEntries(),
});

watchMediaPresets({
  presets: {
    year: props.yearPreset,
    minRating: props.minRatingPreset,
    genre: props.genrePreset,
    kind: props.kindPreset,
    status: props.statusPreset,
    platform: props.platformPreset,
  },
  on: {
    year: onYear,
    minRating: onMinRating,
    genre: (genre) => (filters.genres = new Set([genre])),
    kind: onKind,
    status: onStatus,
    platform: (platform) => (filters.platform = platform),
  },
  consume(): void {
    emit('preset-consumed');
  },
});

const applyUpdated = detailSelection.applyUpdated;

const { onSaved } = createMediaSaveActions({
  api,
  t: (key, named) => t(key, named ?? {}),
  notify: (message, options) => pushToast(message, options),
  applyUpdated,
});

/**
 * CAS 删除成功先登记，等抽屉真正关闭（after-leave）再移除卡片：
 * 立即移除会让 `selected` 变 null、抽屉在离场动画前卸载，`close` 事件不触发，
 * 详情 hash 不会被清理（用户刷新后回到 404 深链接）。
 */
const pendingDeleted = ref<MediaEntryResponse | null>(null);

function onDeleted(entry: MediaEntryResponse): void {
  pendingDeleted.value = entry;
}

/** 抽屉关闭：先收尾详情路由，再应用待删除条目（移除卡片/修正总数/刷新统计/提示）。 */
function onDetailClose(): void {
  detailSelection.closeDetail();
  const deleted = pendingDeleted.value;
  if (deleted === null) return;
  pendingDeleted.value = null;
  const id = deleted.media.id;
  const removed = entries.value.find((entry) => entry.media.id === id);
  entries.value = entries.value.filter((entry) => entry.media.id !== id);
  total.value = Math.max(0, total.value - 1);
  void refreshLibraryStats();
  if (removed) {
    pushToast(t('mv.toast.deleted', { title: removed.media.title ?? id }), {
      tone: 'success',
      actionLabel: t('mv.toast.undo'),
      onAction: () => void undoDelete(deleted),
    });
  }
}

/**
 * 删除撤销：用删除前完整条目重建 media/links/marks（ADR-130）。
 * 动态加载重建模块，避免把请求构造/更新逻辑推回首屏；成功后重拉列表与统计。
 */
async function undoDelete(entry: MediaEntryResponse): Promise<void> {
  try {
    const { recreateDeletedMedia } = await import('./delete-undo');
    const restored = await recreateDeletedMedia(api, entry);
    pushToast(t('mv.toast.restored', { title: restored.media.title ?? entry.media.id }), {
      tone: 'success',
    });
    await loadEntries();
    await refreshLibraryStats();
  } catch (error: unknown) {
    pushToast(t('mv.toast.restoreFailed', { message: describeError(error, t) }), { tone: 'error' });
  }
}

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
      @close="onDetailClose"
      @updated="applyUpdated"
      @saved="onSaved"
      @deleted="onDeleted"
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
      :genre-filter-label="genreFilterLabel"
      :show-rating-filter="showRatingFilter"
      :rating-options="ratingOptions"
      :entries="entries"
      :marks="marks"
      @close="filterOpen = false"
      @update:search-input="searchInput = $event"
      @update:status="onStatus"
      @update:sort="onSort"
      @update:min-rating="onMinRating"
      @update:year="onYear"
      @update:decade="onDecade"
      @update:platform="filters.platform = $event"
      @toggle-genre="toggleGenre"
      @toggle-mark="toggleMarkFilter"
      @clear-marks="clearMarkFilter"
      @clear-client="clearClientFilters"
      @clear-platform="clearPlatformFilter"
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
