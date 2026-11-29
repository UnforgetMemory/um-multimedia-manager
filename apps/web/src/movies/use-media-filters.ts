/** 媒体库筛选模型（Vue 视图与模板共用；从 MoviesView 抽出以满足 ≤600 行守卫）。 */
import { computed } from 'vue';
import { kindVerb } from './media-kind-presentation';

export const KIND_OPTIONS = ['movie', 'tv', 'music', 'book', 'game', 'product'] as const;
export type MediaKind = (typeof KIND_OPTIONS)[number];
export const STATUS_OPTIONS = ['0', '1', '2', '3'] as const;
export type StatusFilter = '' | (typeof STATUS_OPTIONS)[number];

export interface MediaFilters {
  q: string;
  status: StatusFilter;
  kind: MediaKind;
  sort: 'updated' | 'title' | 'rating';
  markIds: Set<string>;
  /** 客户端类型化筛选：题材/流派/分类（多选，OR）。 */
  genres: Set<string>;
  /** 客户端评分门槛：'' 不限；'6' 表示 ≥6。商品不展示评分筛选。 */
  minRating: '' | '6' | '7' | '8' | '9';
}

type Translate = (key: string, named?: Record<string, unknown>) => string;

/**
 * 生效中的筛选维度数（筛选按钮角标）：搜索/状态/题材/评分/标注各算 1；
 * 排序与类型 Tab 属浏览导航，不算「筛选」。纯函数，单测可裸测。
 */
export function countActiveFilters(filters: MediaFilters): number {
  return (
    (filters.q.trim() !== '' ? 1 : 0) +
    (filters.status !== '' ? 1 : 0) +
    (filters.genres.size > 0 ? 1 : 0) +
    (filters.minRating !== '' ? 1 : 0) +
    (filters.markIds.size > 0 ? 1 : 0)
  );
}

/**
 * 统一 SegmentedControl/Select 的 v-model 桥：写回 filters 后立即重取。
 * 类型 Tab（全部 + 5 类）与状态/排序选项都在这里集中，视图只负责布局。
 */
export function useMediaFilters(options: {
  filters: MediaFilters;
  reload: () => void;
  t: Translate;
}) {
  const { filters, reload, t } = options;

  function setStatus(value: StatusFilter): void {
    if (filters.status === value) return;
    filters.status = value;
    reload();
  }

  const statusModel = computed({
    get: (): string => filters.status,
    set: (value: string) => setStatus(value as StatusFilter),
  });

  const kindModel = computed({
    get: (): string => filters.kind,
    set: (value: string) => {
      const next = value as MediaKind;
      if (filters.kind === next) return;
      filters.kind = next;
      reload();
    },
  });

  const statusOptions = computed(() => [
    { value: '', label: t('mv.filters.all') },
    ...STATUS_OPTIONS.map((status) => ({
      value: status,
      // 全部 Tab 用影视「看」的通用词；切到音乐/图书/游戏/商品后自动变「听/读/玩/买」。
      label: t(`mv.status.${kindVerb(filters.kind)}.${status}`),
    })),
  ]);

  const kindOptions = computed(() =>
    KIND_OPTIONS.map((kind) => ({ value: kind, label: t(`mv.kind.${kind}`) })),
  );

  const sortOptions = computed(() => [
    { value: 'updated', label: t('mv.filters.sortUpdated') },
    { value: 'title', label: t('mv.filters.sortTitle') },
    { value: 'rating', label: t('mv.filters.sortRating') },
  ]);

  const createKindOptions = computed(() =>
    KIND_OPTIONS.map((kind) => ({ value: kind, label: t(`mv.kind.${kind}`) })),
  );

  /** 子组件事件（字符串）→ 筛选模型的桥接；状态/排序变更立即重取。 */
  const onKind = (value: string): void => {
    kindModel.value = value;
  };
  const onStatus = (value: string): void => {
    statusModel.value = value;
  };
  const onSort = (value: string): void => {
    filters.sort = value as MediaFilters['sort'];
    reload();
  };
  /** 评分门槛由服务端筛选 watch 触发重取，这里只写值。 */
  const onMinRating = (value: string): void => {
    filters.minRating = value as MediaFilters['minRating'];
  };

  return {
    statusModel,
    kindModel,
    statusOptions,
    kindOptions,
    sortOptions,
    createKindOptions,
    onKind,
    onStatus,
    onSort,
    onMinRating,
  };
}
