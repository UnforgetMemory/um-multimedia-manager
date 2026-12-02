<script setup lang="ts">
/**
 * 记录镜像视图（ADR-062）：库侧栏 + 状态/搜索筛选 + 记录表 + 分页 + 记录详情浮层 + 整库导出。
 *
 * 从 `App.vue` 整体搬出：App 只保留外壳（顶栏、视图路由、主题/语言、健康徽章），
 * 记录视图自带 `useRecordsQuery`（筛选/分页/竞态）与 `createRecordsData`（库列表 + 首库记录）。
 * 这样两个视图互不依赖，App 也不再为「记录视图的 20 个模板变量」买单。
 *
 * `/health` 归 App（顶栏在线徽章），本组件只取 `/api/stores` 与 `/api/records`。
 */
import { computed, defineAsyncComponent, onMounted, onUnmounted } from 'vue';
import { useI18n } from '../i18n';
import { api } from '../api';
import type { ListRecordsResponse } from '@umm/contracts/api';
import { collectStoreExport, exportFileName, EXPORT_PAGE_SIZE } from '../export';
import { downloadJson } from '../download';
import { createRecordDateFormatter } from '../records-view';
import { describeError } from '../error-text';
import { RECORDS_PAGE_SIZE } from '../use-records-query';
import { safeRecordUrl } from '../url-safety';
import { isSearchShortcut } from '../keyboard';
import { useRecordsSession } from './records-session';
import {
  UiAlert,
  UiBadge,
  UiButton,
  UiInput,
  UiPagination,
  UiSelect,
  UiSideNav,
  UiTable,
  pushToast,
  type SideNavItem,
  type TableColumn,
  type TableRow,
} from '@umm/web-ui';

const props = defineProps<{
  /** 外壳的 `/health` 失败文案：服务不可达时与记录取数失败共用同一条横幅（拆分前行为）。 */
  healthError?: string;
}>();

const emit = defineEmits<{
  /** 请求外壳重跑 `/health`（横幅的「重试」按钮）。 */
  retry: [];
}>();

const { t, locale } = useI18n();

/** 横幅文案：健康探针失败优先（它说明整个后端不可达，比单次取数失败更根因）。 */
const bannerError = computed(() => (props.healthError ? props.healthError : state.error));

/** 记录详情是用户点行才需要的浮层：异步加载，并且只在有选中记录时挂载。 */
const RecordDetailDialog = defineAsyncComponent(() => import('../RecordDetailDialog.vue'));

/*
 * State is session-scoped (ADR-094): switching to movies and back keeps the store,
 * filters, page, search, selection and export state. The template reads state.* /
 * records.* because destructured refs would not unwrap in <script setup>.
 */
const { state, records, loadRecordsData } = useRecordsSession();

/** 侧栏数据：库名 + 条数（UiSideNav 只认 value/label/count）。 */
const storeItems = computed<SideNavItem[]>(() =>
  state.stores.map((item) => ({ value: item.store, label: item.store, count: item.count })),
);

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
const tableRows = computed(() => records.entries as unknown as TableRow[]);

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
  state.selected = asEntry(row);
}

/** 记录镜像状态过滤（UiSelect 的 options 形态）。 */
const statusOptions = computed(() => [
  { value: '', label: t('filter.all') },
  { value: '0', label: t('status.none') },
  { value: '1', label: t('status.wish') },
  { value: '2', label: t('status.done') },
  { value: '3', label: t('status.doing') },
]);

/** 记录表「更新时间」（与详情同口径；Intl 实例按 locale 缓存复用，见 records-view.ts）。 */
const formatRecordDate = createRecordDateFormatter();
function formatDate(iso: string | undefined): string {
  return formatRecordDate(locale.value, iso);
}

/** 整库导出（JSON，无损；载荷可反向喂 ingest 复放）。 */
async function exportStore(): Promise<void> {
  if (!state.activeStore || state.exporting) return;
  state.exporting = true;
  state.error = '';
  try {
    const store = state.activeStore;
    const payload = await collectStoreExport(store, async (offset) => {
      return (await api.fetchRecords({ store, limit: EXPORT_PAGE_SIZE, offset })).entries;
    });
    // 下载与 Blob URL 释放的时序由 download.ts 统一处理（立即 revoke 会让部分浏览器下不到数据）。
    downloadJson(payload, exportFileName(store, payload.exportedAt));
    pushToast(t('export.done', { count: payload.count }), { tone: 'success' });
  } catch (e: unknown) {
    state.error = describeError(e, t);
  } finally {
    state.exporting = false;
  }
}

/** `/` 聚焦记录镜像的搜索框（输入中让位给打字）。 */
function focusRecordSearch(): void {
  document.querySelector<HTMLInputElement>('.filters input[type="search"]')?.focus();
}

/** 记录视图的 `/` 快捷键：本组件只在记录视图挂载，因此不需要再判断当前视图。 */
function onSearchShortcut(event: KeyboardEvent): void {
  if (!isSearchShortcut(event)) return;
  event.preventDefault();
  focusRecordSearch();
}

onMounted(() => {
  window.addEventListener('keydown', onSearchShortcut);
  void loadRecordsData();
});

onUnmounted(() => {
  window.removeEventListener('keydown', onSearchShortcut);
});
</script>

<template>
  <div>
    <UiAlert v-if="bannerError" tone="error" class="mb-4">
      <span class="mr-3">{{ bannerError }}</span>
      <UiButton
        size="sm"
        variant="secondary"
        @click="
          () => {
            emit('retry');
            loadRecordsData();
          }
        "
        >{{ t('error.retry') }}</UiButton
      >
    </UiAlert>

    <div class="layout">
      <!-- 空态提示只在「确知为空」时出现：取数失败由横幅如实上报，不得谎报镜像为空 -->
      <UiSideNav
        v-model="state.activeStore"
        class="stores"
        :items="storeItems"
        :label="t('stores.label')"
        :empty-text="state.stores.length === 0 && !state.error ? t('stores.empty') : ''"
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
              v-model="records.statusFilter"
              :options="statusOptions"
              shape="box"
              class="filter-select"
            />
          </label>
          <label class="filter-field">
            {{ t('filter.search') }}
            <UiInput
              v-model="records.searchInput"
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
            records.unavailable
              ? '—'
              : state.activeStore
                ? t('filter.count', { count: records.effectiveTotal })
                : t('filter.pickStore')
          }}</span>
          <UiButton
            class="export-btn"
            :disabled="!state.activeStore || state.exporting"
            :loading="state.exporting"
            @click="exportStore"
          >
            {{ state.exporting ? t('export.busy') : t('export.button') }}
          </UiButton>
        </div>

        <UiTable
          :columns="recordColumns"
          :rows="tableRows"
          row-key="key"
          :selected-key="state.selected?.key"
          :loading="records.loading"
          :loading-rows="8"
          :loading-text="t('table.loading')"
          :aria-label="t('table.ariaLabel')"
          :scroll-hint="t('table.scrollHint')"
          @row-click="openRecord"
        >
          <template #empty>
            {{ records.unavailable ? t('records.loadError') : t('table.empty') }}
            <UiButton
              v-if="records.hasFilter"
              class="ml-3 align-middle"
              size="sm"
              @click="records.clearFilters"
            >
              {{ t('table.clearFilters') }}
            </UiButton>
            <UiButton
              v-if="records.unavailable"
              class="ml-3 align-middle"
              size="sm"
              @click="loadRecordsData()"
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
        <p v-if="!records.loading" class="sr-only" aria-live="polite">
          {{ t('table.resultCount', { count: records.effectiveTotal }) }}
        </p>

        <UiPagination
          :offset="records.offset"
          :limit="RECORDS_PAGE_SIZE"
          :has-prev="records.canPrev"
          :has-next="records.canNext"
          :total="records.effectiveTotal"
          :page-text="t('pager.pageOf', { page: records.currentPage, count: records.pageCount })"
          :jumpable="records.pageCount > 1"
          :jump-label="t('pager.jumpTo')"
          :jump-range-label="t('pager.range')"
          :jump="records.jumpToPage"
          :loading="records.loading"
          :prev-label="t('pager.prev')"
          :next-label="t('pager.next')"
          :first-label="t('pager.first')"
          :last-label="t('pager.last')"
          :status-label="t('pager.offset', { offset: records.offset })"
          :loading-label="t('pager.loading')"
          :aria-label="t('pager.ariaLabel')"
          @jump="records.jumpToPage"
          @prev="records.jumpToPage(records.offset - RECORDS_PAGE_SIZE)"
          @next="records.jumpToPage(records.offset + RECORDS_PAGE_SIZE)"
          @first="records.jumpToPage(0)"
          @last="records.jumpToPage((records.pageCount - 1) * RECORDS_PAGE_SIZE)"
        />
      </main>
    </div>

    <RecordDetailDialog
      v-if="state.selected"
      :record="state.selected"
      @close="state.selected = null"
    />
  </div>
</template>
