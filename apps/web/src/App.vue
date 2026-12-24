<script setup lang="ts">
/**
 * 应用外壳（ADR-062）：顶栏（视图切换 / 在线徽章 / 语言 / 主题）+ 视图路由 + toast 宿主。
 *
 * 记录镜像已整体搬到 `records/RecordsView.vue`（自带库侧栏、筛选、分页、导出与详情浮层），
 * 电影墙在 `movies/MoviesView.vue`。本文件只负责「外壳」与持久化偏好。
 */
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type Component,
} from 'vue';
import { useI18n } from './i18n';
import AppTopbar from './AppTopbar.vue';
import type { HealthResponse } from '@umm/contracts/api';
import { api } from './api';
import { loadStoredView, storeView } from './view';
import { storeLocale, type WebLocale } from './locales';
import { applyTheme, loadStoredTheme, storeTheme, type ThemePref } from './theme';
import MoviesView from './movies/MoviesView.vue';
import { parseMediaHash, replaceMediaHash } from './movies/media-route';
const RecordsView = defineAsyncComponent(() => import('./records/RecordsView.vue'));
const WarehouseView = defineAsyncComponent(() => import('./warehouse/WarehouseView.vue'));
import { UiToaster, type NavItem } from '@umm/web-ui';

const { t, locale } = useI18n();

/**
 * 语言切换必须同步 <html lang>：读屏用哪种语音、字体回退与断行规则都看它。
 * 只改 vue-i18n 的 locale 而不改 lang，英文界面会被中文语音朗读。
 */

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

/** 顶层视图：记录镜像 / 我的电影 / 数据仓库（分析检索）/ 组件画廊（dev）。 */
type View = 'records' | 'movies' | 'warehouse' | 'gallery';
// 视图偏好与语言/主题同样持久化：上次停在哪就回到哪（gallery 不记忆，见 view.ts）
const initialMediaRoute =
  typeof window === 'undefined' ? null : parseMediaHash(window.location.hash);
const view = ref<View>(initialMediaRoute ? 'movies' : (loadStoredView() ?? 'movies'));

/** 当前视图的标题键（导航、main 的 h2、document.title 共用同一来源）。 */
const viewTitle = computed(() => {
  if (view.value === 'records') return t('nav.records');
  if (view.value === 'warehouse') return t('nav.warehouse');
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
    { value: 'warehouse', label: t('nav.warehouse') },
  ];
  if (showGallery) items.push({ value: 'gallery', label: t('nav.gallery') });
  return items;
});

/** UiNav 的 model 是 string；这里收窄回视图联合类型（类型门禁友好）。 */
function setView(value: string): void {
  const next = value as View;
  if (next === view.value) return;
  if (next !== 'movies' && typeof window !== 'undefined' && parseMediaHash(window.location.hash)) {
    replaceMediaHash(null);
  }
  view.value = next;
  /*
   * 顶层视图切换回到顶部：电影墙可能已滚到很深的位置，切到记录镜像不应落在半截。
   * nextTick 等旧视图卸载/滚动锁释放后再滚，否则会被浮层锁吞掉。
   */
  void nextTick(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  });
}

/**
 * 数据仓库的检索结果 → 电影墙详情深链接：
 * 先切视图（MoviesView 挂载时读 hash），再写 hash；两者同一微任务内完成，
 * 用户看到的是「直接打开详情」而不是「先闪一下海报墙」。
 */
function openMediaFromWarehouse(id: string): void {
  setView('movies');
  replaceMediaHash({ mediaId: id });
}

/** 年份分布点击：电影墙挂载后应用一次年份筛选（应用后清空，避免重复触发）。 */
const movieYearPreset = ref<number | null>(null);
const movieMinRatingPreset = ref<number | null>(null);
const movieGenrePreset = ref<string | null>(null);
const movieKindPreset = ref<string | null>(null);
const movieStatusPreset = ref<string | null>(null);
const moviePlatformPreset = ref<string | null>(null);
function filterMediaByYear(year: number): void {
  movieYearPreset.value = year;
  setView('movies');
}

/** 评分分布点击：与年份一样一次性预置 minRating（空选「未评分」不可下钻）。 */
function filterMediaByRating(minRating: number): void {
  movieMinRatingPreset.value = minRating;
  setView('movies');
}

function filterMediaByGenre(genre: string): void {
  movieGenrePreset.value = genre;
  setView('movies');
}

function filterMediaByKind(kind: string): void {
  movieKindPreset.value = kind;
  setView('movies');
}

function filterMediaByStatus(status: string): void {
  movieStatusPreset.value = status;
  setView('movies');
}

function filterMediaByPlatform(platform: string): void {
  moviePlatformPreset.value = platform;
  setView('movies');
}

function clearMoviePresets(): void {
  movieYearPreset.value = null;
  movieMinRatingPreset.value = null;
  movieGenrePreset.value = null;
  movieKindPreset.value = null;
  movieStatusPreset.value = null;
  moviePlatformPreset.value = null;
}

/** 顶栏在线徽章：`/health` 只在这里取（记录视图不再重复请求）。 */
const health = ref<HealthResponse | null>(null);
/**
 * 探针失败的文案：记录视图的行为与拆分前一致——服务不可达时在横幅里如实显示，
 * 而不是只留一个离线的顶栏徽章（键 `error.unreachable` 由 i18n 使用一致性守卫跟踪）。
 */
const healthError = ref('');
async function loadHealth(): Promise<void> {
  try {
    health.value = await api.fetchHealth();
    healthError.value = '';
  } catch (e: unknown) {
    healthError.value = t('error.unreachable', {
      message: e instanceof Error ? e.message : String(e),
    });
  }
}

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

/** 视图偏好持久化：gallery 不记忆（dev-only，见 view.ts）。 */
watch(view, (value) => {
  if (value !== 'gallery') storeView(value);
});

/** 首屏后空闲预取记录 chunk：保持 initial JS 不变，切换记录 tab 时少等一次下载。 */
function prefetchRecordsView(): void {
  if (view.value === 'records') return;
  void import('./records/RecordsView.vue');
}

onMounted(async () => {
  themeMedia = matchMedia('(prefers-color-scheme: dark)');
  themeMedia.addEventListener('change', onSystemThemeChange);
  const idle = globalThis.requestIdleCallback;
  if (typeof idle === 'function') idle(prefetchRecordsView, { timeout: 2000 });
  else setTimeout(prefetchRecordsView, 1500);
  await loadHealth();
});

onUnmounted(() => {
  themeMedia?.removeEventListener('change', onSystemThemeChange);
});
</script>

<template>
  <div class="shell" :class="{ 'shell--wide': view === 'movies' || view === 'warehouse' }">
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

    <!-- 视图切换：out-in + 只进入淡入（旧 main 先卸载防 id 重复；不写离开过渡防 shell 宽度切换回流） -->
    <Transition
      mode="out-in"
      enter-active-class="view-switch-enter-active"
      enter-from-class="view-switch-enter-from"
    >
      <RecordsView
        v-if="view === 'records'"
        key="records"
        :health-error="healthError"
        @retry="loadHealth()"
      />

      <WarehouseView
        v-else-if="view === 'warehouse'"
        key="warehouse"
        @open-media="openMediaFromWarehouse"
        @filter-year="filterMediaByYear"
        @filter-rating="filterMediaByRating"
        @filter-genre="filterMediaByGenre"
        @filter-kind="filterMediaByKind"
        @filter-status="filterMediaByStatus"
        @filter-platform="filterMediaByPlatform"
      />

      <GalleryView v-else-if="showGallery && view === 'gallery'" key="gallery" />
      <MoviesView
        v-else
        key="movies"
        :year-preset="movieYearPreset"
        :min-rating-preset="movieMinRatingPreset"
        :genre-preset="movieGenrePreset"
        :kind-preset="movieKindPreset"
        :status-preset="movieStatusPreset"
        :platform-preset="moviePlatformPreset"
        @preset-consumed="clearMoviePresets"
      />
    </Transition>
    <!-- Toast 宿主挂在 body 级：模态浮层把 #app 置 inert 时，toast 本体穿透、行动按钮仍可点 -->
    <Teleport to="body">
      <UiToaster :close-label="t('toast.close')" />
    </Teleport>
  </div>
</template>
