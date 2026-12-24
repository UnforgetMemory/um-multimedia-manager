<script setup lang="ts">
/**
 * 数据仓库视图（ADR-118 分析搜索业务 + ADR-119 索引底座）：
 * 全库概览、按类型/状态/平台分布、跨实体检索、服务流事件。
 *
 * 只读工具面：所有数据来自 `/api/warehouse/*`，不在前端做二次聚合（口径唯一）。
 * 语义：`<search>` + 原生 `<form>` 提交（IME 组合期间的 Enter 由浏览器抑制，
 * 无需自定义 keydown）；结果条数经单一 polite live region 播报；分布条是装饰，
 * 数值文本本身承担语义（读屏不读第二遍）。
 */
import { computed, onMounted, ref } from 'vue';
import type {
  WarehouseFlowEvent,
  WarehouseOverview,
  WarehouseSearchHit,
} from '@umm/contracts/api-warehouse';
import { registerMessages, useI18n } from '../i18n';
import { describeError } from '../error-text';
import { downloadJson } from '../download';
import { safeRecordUrl } from '../url-safety';
import { kindLabelKey } from '../movies/media-kind-presentation';
import {
  UiAlert,
  UiBadge,
  UiButton,
  UiEmptyState,
  UiIcon,
  UiInput,
  UiSkeleton,
  pushToast,
} from '@umm/web-ui';
import { createWarehouseApi, type WarehouseApi } from './api';
import { WAREHOUSE_MESSAGES } from './locales';
import {
  activityDistribution,
  buildStatCards,
  createEventTimeFormatter,
  kindDistribution,
  platformDistribution,
  sourceLabelKey,
  statusDistribution,
} from './presentation';
import WarehouseInsights from './WarehouseInsights.vue';
import WarehouseTypeStatus from './WarehouseTypeStatus.vue';
import WarehouseBackupImport from './WarehouseBackupImport.vue';
import WarehouseAudit from './WarehouseAudit.vue';
import './warehouse.css';

// 视图级词典在 chunk 加载时并入：首屏主词典不再背这 60+ 键（ADR-120）。
registerMessages(WAREHOUSE_MESSAGES);

const props = withDefaults(defineProps<{ api?: WarehouseApi }>(), { api: undefined });

const emit = defineEmits<{
  /** 在电影墙打开该主体详情（App 负责切视图 + 写 hash 深链接）。 */
  'open-media': [id: string];
  /** 年份分布点击：切电影墙并预置年份筛选。 */
  'filter-year': [year: number];
  /** 评分分布点击：切电影墙并预置最低评分筛选。 */
  'filter-rating': [minRating: number];
  /** 题材分布点击：切电影墙并预置题材（单选）筛选。 */
  'filter-genre': [genre: string];
  'filter-kind': [kind: string];
  'filter-status': [status: string];
  'filter-platform': [platform: string];
}>();

const { t, locale } = useI18n();
const api = props.api ?? createWarehouseApi();

const overview = ref<WarehouseOverview | null>(null);
const overviewError = ref('');
const loadingOverview = ref(true);
const exporting = ref(false);

/** 媒体库备份（ADR-125）：下载 JSON；失败用 toast（不挤占概览错误横幅）。 */
async function exportBackup(): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const backup = await api.exportBackup();
    const stamp = backup.exportedAt.replace(/:/g, '').replace(/\..*$/, '');
    downloadJson(backup, `umm-media-backup-${stamp}.json`);
    pushToast(t('warehouse.backup.done', { count: backup.media.length }), { tone: 'success' });
  } catch (error: unknown) {
    pushToast(t('warehouse.backup.failed', { message: describeError(error, t) }), {
      tone: 'error',
    });
  } finally {
    exporting.value = false;
  }
}

function onBackupImported(): void {
  void Promise.all([loadOverview(), loadEvents()]);
}

const events = ref<WarehouseFlowEvent[]>([]);
const eventsError = ref('');
const loadingEvents = ref(true);
const query = ref('');
const searchedQuery = ref('');
const searching = ref(false);
const loadingMore = ref(false);
const searchError = ref('');
const hits = ref<WarehouseSearchHit[] | null>(null);
const hasMore = ref(false);
const searchInput = ref<{ focus: () => void } | null>(null);
/** 请求代号：新检索/重置会让在途响应失效（防旧结果覆盖新状态）。 */
let searchGeneration = 0;

/** 首屏只取 10 条：既让「加载更多」有意义，也减少一次渲染的 DOM 量。 */
const SEARCH_PAGE_SIZE = 10;

const statCards = computed(() => (overview.value ? buildStatCards(overview.value) : []));
const kinds = computed(() => (overview.value ? kindDistribution(overview.value) : []));
const statuses = computed(() => (overview.value ? statusDistribution(overview.value) : []));
const platforms = computed(() => (overview.value ? platformDistribution(overview.value) : []));
const activity = computed(() => (overview.value ? activityDistribution(overview.value) : []));

interface ResultRow {
  hit: WarehouseSearchHit;
  href: string | null;
  poster: string | null;
}

/** 检索结果的安全绑定：外链只认 http(s)，海报同理（防旧库里的可执行 scheme）。 */
const results = computed<ResultRow[]>(() =>
  (hits.value ?? []).map((hit) => ({
    hit,
    href: hit.source === 'record' ? safeRecordUrl(hit.url) : null,
    poster: safeRecordUrl(hit.posterUrl),
  })),
);

const searchAnnouncement = computed(() => {
  if (searching.value) return t('warehouse.search.running');
  if (hits.value === null) return t('warehouse.search.idle');
  return t('warehouse.search.summary', {
    count: hits.value.length,
    query: searchedQuery.value,
  });
});

const STATUS_KEYS: Record<number, string> = {
  0: 'status.none',
  1: 'status.wish',
  2: 'status.done',
  3: 'status.doing',
};

function statusLabel(code: number): string {
  return t(STATUS_KEYS[code] ?? `status.${code}`);
}

/** 类型标签（null 不渲染；模板里只用于 v-if 为真的分支）。 */
function kindLabel(kind: string | null): string {
  return kind === null ? '' : t(kindLabelKey(kind));
}

const formatEventTime = createEventTimeFormatter();
function formatTime(iso: string): string {
  return formatEventTime(locale.value, iso);
}

async function loadOverview(): Promise<void> {
  loadingOverview.value = true;
  overviewError.value = '';
  try {
    overview.value = (await api.fetchOverview()).overview;
  } catch (error: unknown) {
    overviewError.value = describeError(error, t);
  } finally {
    loadingOverview.value = false;
  }
}

async function loadEvents(): Promise<void> {
  loadingEvents.value = true;
  eventsError.value = '';
  try {
    events.value = (await api.fetchEvents(8)).events;
  } catch (error: unknown) {
    eventsError.value = describeError(error, t);
  } finally {
    loadingEvents.value = false;
  }
}

async function submitSearch(): Promise<void> {
  const q = query.value.trim();
  if (q === '') {
    searchError.value = t('warehouse.search.required');
    searchInput.value?.focus();
    return;
  }
  const generation = ++searchGeneration;
  loadingMore.value = false;
  hasMore.value = false;
  searching.value = true;
  searchError.value = '';
  try {
    const result = await api.search(q, { limit: SEARCH_PAGE_SIZE, offset: 0 });
    if (generation !== searchGeneration) return;
    hits.value = result.hits;
    hasMore.value = result.hasMore;
    searchedQuery.value = q;
  } catch (error: unknown) {
    if (generation !== searchGeneration) return;
    searchError.value = describeError(error, t);
    hits.value = null;
    hasMore.value = false;
  } finally {
    if (generation === searchGeneration) searching.value = false;
  }
}

async function loadMore(): Promise<void> {
  const current = hits.value;
  if (!hasMore.value || loadingMore.value || searching.value || current === null) return;
  const generation = searchGeneration;
  loadingMore.value = true;
  searchError.value = '';
  try {
    const page = await api.search(searchedQuery.value, {
      limit: SEARCH_PAGE_SIZE,
      offset: current.length,
    });
    if (generation !== searchGeneration) return;
    hits.value = [...current, ...page.hits];
    hasMore.value = page.hasMore;
  } catch (error: unknown) {
    if (generation !== searchGeneration) return;
    // Keep already-rendered results; the banner explains the failure and retry is the button itself.
    searchError.value = describeError(error, t);
  } finally {
    if (generation === searchGeneration) loadingMore.value = false;
  }
}

/** 清空检索状态并把焦点还给输入框（空态行动）。 */
function resetSearch(): void {
  searchGeneration += 1;
  searching.value = false;
  loadingMore.value = false;
  query.value = '';
  hits.value = null;
  hasMore.value = false;
  searchError.value = '';
  searchedQuery.value = '';
  searchInput.value?.focus();
}

onMounted(() => {
  void loadOverview();
  void loadEvents();
});
</script>

<template>
  <main id="main-content" class="warehouse" tabindex="-1">
    <header class="wh-head">
      <div class="wh-head-row">
        <div>
          <h2 class="wh-title">{{ t('nav.warehouse') }}</h2>
          <p class="wh-lead">{{ t('warehouse.lead') }}</p>
        </div>
        <div class="wh-head-actions">
          <WarehouseBackupImport @imported="onBackupImported" />
          <UiButton variant="secondary" :loading="exporting" @click="exportBackup">
            {{ t('warehouse.backup.export') }}
          </UiButton>
        </div>
      </div>
    </header>

    <div class="wh-body">
      <!-- ==================== 概览 ==================== -->
      <section aria-labelledby="wh-overview-heading">
        <h3 id="wh-overview-heading" class="wh-section-title">
          {{ t('warehouse.stats.heading') }}
        </h3>

        <UiAlert v-if="overviewError" tone="error" class="wh-alert">
          <div class="wh-alert-row">
            <span>{{ overviewError }}</span>
            <UiButton size="sm" variant="secondary" @click="loadOverview">
              {{ t('warehouse.retry') }}
            </UiButton>
          </div>
        </UiAlert>

        <ul v-if="loadingOverview" class="wh-stats" aria-hidden="true">
          <li v-for="index in 6" :key="index" class="wh-stat">
            <UiSkeleton width="60%" height="var(--ui-font-size-title-lg)" />
            <UiSkeleton width="85%" />
          </li>
        </ul>
        <ul v-else-if="overview" class="wh-stats">
          <li v-for="card in statCards" :key="card.key" class="wh-stat">
            <span class="wh-stat-value">{{ card.value }}</span>
            <span class="wh-stat-label">{{ t(card.labelKey) }}</span>
            <span class="wh-stat-hint">{{ t(card.hintKey) }}</span>
          </li>
        </ul>
        <div v-if="hasMore" class="wh-more">
          <UiButton variant="secondary" :loading="loadingMore" @click="loadMore">
            {{ t('warehouse.search.more') }}
          </UiButton>
        </div>
      </section>

      <!-- ==================== 分布 ==================== -->
      <div v-if="overview" class="wh-panels">
        <WarehouseTypeStatus
          :kinds="kinds"
          :statuses="statuses"
          @filter-kind="emit('filter-kind', $event)"
          @filter-status="emit('filter-status', $event)"
        />

        <section class="wh-panel" aria-labelledby="wh-platforms-heading">
          <h3 id="wh-platforms-heading" class="wh-section-title">
            {{ t('warehouse.platforms.heading') }}
          </h3>
          <p class="wh-section-hint">{{ t('warehouse.platforms.hint') }}</p>
          <UiEmptyState
            v-if="platforms.length === 0"
            compact
            :title="t('warehouse.platforms.emptyTitle')"
            :hint="t('warehouse.platforms.emptyHint')"
          />
          <ul v-else class="wh-bars">
            <li v-for="row in platforms" :key="row.key" class="wh-bar-row">
              <UiButton
                type="button"
                variant="ghost"
                class="wh-bar-row-button"
                :title="
                  t('warehouse.distribution.filterPlatform', { platform: row.label ?? row.key })
                "
                @click="emit('filter-platform', row.key)"
              >
                <span class="wh-bar-head">
                  <span class="wh-bar-label">{{ row.label ?? row.key }}</span>
                  <span class="wh-bar-value">
                    {{
                      t('warehouse.distribution.value', { count: row.count, percent: row.percent })
                    }}
                  </span>
                </span>
                <span class="wh-bar-track" aria-hidden="true">
                  <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
                </span>
              </UiButton>
            </li>
          </ul>
        </section>

        <section class="wh-panel" aria-labelledby="wh-activity-heading">
          <h3 id="wh-activity-heading" class="wh-section-title">
            {{ t('warehouse.activity.heading') }}
          </h3>
          <p class="wh-section-hint">
            {{ t('warehouse.activity.hint', { count: overview.eventCount }) }}
          </p>
          <UiEmptyState
            v-if="overview.eventCount === 0"
            compact
            :title="t('warehouse.activity.emptyTitle')"
            :hint="t('warehouse.activity.emptyHint')"
          />
          <ul v-else class="wh-bars">
            <li v-for="row in activity" :key="row.date" class="wh-bar-row">
              <div class="wh-bar-head">
                <span class="wh-bar-label">
                  <time :datetime="row.date">{{ row.label }}</time>
                </span>
                <span class="wh-bar-value">
                  {{ t('warehouse.activity.count', { count: row.count }) }}
                </span>
              </div>
              <span class="wh-bar-track" aria-hidden="true">
                <span class="wh-bar-fill" :style="{ width: `${row.percent}%` }" />
              </span>
            </li>
          </ul>
        </section>

        <WarehouseInsights
          v-if="overview"
          :overview="overview"
          @open-media="emit('open-media', $event)"
          @filter-year="emit('filter-year', $event)"
          @filter-rating="emit('filter-rating', $event)"
          @filter-genre="emit('filter-genre', $event)"
        />
      </div>

      <!-- ==================== 完整性审计 ==================== -->
      <WarehouseAudit :api="api" />
      <!-- ==================== 检索 ==================== -->
      <section class="wh-panel wh-search" aria-labelledby="wh-search-heading">
        <h3 id="wh-search-heading" class="wh-section-title">
          {{ t('warehouse.search.heading') }}
        </h3>
        <p class="wh-section-hint" id="wh-search-hint">{{ t('warehouse.search.hint') }}</p>

        <search>
          <form
            class="wh-search-form"
            aria-labelledby="wh-search-heading"
            @submit.prevent="submitSearch"
          >
            <label class="wh-search-label" for="wh-q">{{ t('warehouse.search.label') }}</label>
            <div class="wh-search-row">
              <UiInput
                ref="searchInput"
                v-model="query"
                input-id="wh-q"
                name="q"
                type="search"
                shape="pill"
                clearable
                required
                :clear-label="t('warehouse.search.clear')"
                :placeholder="t('warehouse.search.placeholder')"
                aria-describedby="wh-search-hint"
              >
                <template #prefix>
                  <UiIcon name="search" :size="14" aria-hidden="true" />
                </template>
              </UiInput>
              <UiButton type="submit" variant="primary" :loading="searching">
                {{ t('warehouse.search.submit') }}
              </UiButton>
            </div>
          </form>
        </search>

        <UiAlert v-if="searchError" tone="error" class="wh-alert">{{ searchError }}</UiAlert>
        <p class="sr-only" role="status" aria-live="polite">{{ searchAnnouncement }}</p>

        <UiEmptyState
          v-if="hits !== null && results.length === 0 && !searching"
          compact
          :title="t('warehouse.search.emptyTitle')"
          :hint="t('warehouse.search.emptyHint')"
        >
          <template #action>
            <UiButton size="sm" variant="secondary" @click="resetSearch">
              {{ t('warehouse.search.reset') }}
            </UiButton>
          </template>
        </UiEmptyState>

        <ul v-else-if="results.length > 0" class="wh-results">
          <li
            v-for="row in results"
            :key="`${row.hit.source}:${row.hit.store}:${row.hit.key}`"
            class="wh-result"
          >
            <img
              v-if="row.poster"
              class="wh-result-poster"
              :src="row.poster"
              alt=""
              loading="lazy"
              decoding="async"
              referrerpolicy="no-referrer"
            />
            <div class="wh-result-body">
              <p class="wh-result-title">{{ row.hit.title }}</p>
              <p v-if="row.hit.subtitle" class="wh-result-sub">{{ row.hit.subtitle }}</p>
              <div class="wh-result-meta">
                <UiBadge tone="brand" :dot="false">
                  {{ t(sourceLabelKey(row.hit.source)) }}
                </UiBadge>
                <UiBadge v-if="row.hit.kind" tone="neutral" :dot="false">
                  {{ kindLabel(row.hit.kind) }}
                </UiBadge>
                <UiBadge :status="row.hit.status">{{ statusLabel(row.hit.status) }}</UiBadge>
                <span v-if="row.hit.rating > 0" class="wh-result-rating">
                  {{ t('warehouse.search.rating', { rating: row.hit.rating }) }}
                </span>
                <time :datetime="row.hit.updatedAt">{{ formatTime(row.hit.updatedAt) }}</time>
              </div>
            </div>
            <div class="wh-result-actions">
              <UiButton
                v-if="row.hit.source === 'media'"
                size="sm"
                variant="secondary"
                @click="emit('open-media', row.hit.key)"
              >
                {{ t('warehouse.search.open') }}
              </UiButton>
              <a
                v-else-if="row.href"
                class="wh-result-link"
                :href="row.href"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ t('warehouse.search.external') }}
              </a>
            </div>
          </li>
        </ul>
      </section>

      <!-- ==================== 服务流事件 ==================== -->
      <section class="wh-panel wh-events" aria-labelledby="wh-events-heading">
        <h3 id="wh-events-heading" class="wh-section-title">
          {{ t('warehouse.events.heading') }}
        </h3>
        <p class="wh-section-hint">{{ t('warehouse.events.hint') }}</p>
        <UiAlert v-if="eventsError" tone="error" class="wh-alert">
          <div class="wh-alert-row">
            <span>{{ eventsError }}</span>
            <UiButton size="sm" variant="secondary" @click="loadEvents">
              {{ t('warehouse.retry') }}
            </UiButton>
          </div>
        </UiAlert>
        <p v-else-if="loadingEvents" class="wh-muted">{{ t('warehouse.events.loading') }}</p>
        <UiEmptyState
          v-else-if="events.length === 0"
          compact
          :title="t('warehouse.events.emptyTitle')"
          :hint="t('warehouse.events.emptyHint')"
        />
        <ul v-else class="wh-event-list">
          <li v-for="event in events" :key="event.id" class="wh-event">
            <code class="wh-event-type">{{ event.type }}</code>
            <time :datetime="event.at">{{ formatTime(event.at) }}</time>
          </li>
        </ul>
      </section>
    </div>
  </main>
</template>
