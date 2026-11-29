/**
 * 详情选中态与「编辑后不再满足筛选」的协调（从 MoviesView 抽出，尺寸门禁 ≤600 行）。
 *
 * 两件事必须同时成立：
 * 1. 编辑后条目不再满足当前筛选 → 必须从墙上移出并修正计数（否则卡片挂在墙上）；
 * 2. **抽屉不能因此凭空消失** —— 用户正在详情里操作，卡片被移出列表后
 *    `selected` 会变 null、抽屉被卸载，编辑到一半面板就没了。
 * 因此把被移出的条目暂存在 `detached`，关闭详情时清空。
 */
import { computed, ref, watch, type Ref } from 'vue';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { hydrateEntry } from './detail-hydration';
import { applyEntryUpdate } from './media-entry-update';
import type { MediaFilters } from './use-media-filters';

export interface DetailSelectionDeps {
  entries: Ref<MediaEntryResponse[]>;
  selectedId: Ref<string | null>;
  total: Ref<number>;
  filters: MediaFilters;
  /** 关闭详情（父级负责 history/路由）。 */
  closeEntry: () => void;
  /** 编辑后刷新全库统计（hero 摘要）。 */
  refreshStats: () => void;
  /** 拉全量详情（列表只带季摘要，详情需要逐集明细）。 */
  fetchDetail: (id: string) => Promise<MediaEntryResponse>;
}

export function useDetailSelection(deps: DetailSelectionDeps) {
  /** 已被筛出但仍处于查看中的条目（保证抽屉不因列表变化而消失）。 */
  const detached = ref<MediaEntryResponse | null>(null);

  const selected = computed<MediaEntryResponse | null>(() => {
    const id = deps.selectedId.value;
    if (id === null) return null;
    // 补全后的全量条目优先（列表项可能只是季摘要，不能用于渲染详情）
    if (detached.value?.media.id === id) return detached.value;
    return deps.entries.value.find((entry) => entry.media.id === id) ?? null;
  });

  /**
   * 选中条目变化时按需补全（列表 seasons 是摘要，详情要逐集明细）。
   * 补全结果放到 detached（selected 优先取它，保证抽屉拿到的是全量）。
   * 内部自带 watch：调用方只管 selectedId，不必记得补全。
   */
  async function hydrateSelected(): Promise<void> {
    await hydrateEntry(
      {
        fetchDetail: deps.fetchDetail,
        selected: () => selected.value,
        onHydrated: (full) => {
          detached.value = full;
        },
      },
      selected.value,
    );
  }
  watch(
    () => deps.selectedId.value,
    () => void hydrateSelected(),
    { immediate: true },
  );

  /** 写回编辑结果；若因筛选被移出，则暂存为 detached 并修正 total。 */
  function applyUpdated(entry: MediaEntryResponse): void {
    const { entries: next, totalDelta } = applyEntryUpdate(deps.entries.value, entry, deps.filters);
    deps.entries.value = next;
    deps.total.value = Math.max(0, deps.total.value + totalDelta);
    // 编辑返回的是全量条目（服务端 PATCH 响应带完整 seasons），可直接作为新基准
    detached.value = totalDelta < 0 ? entry : null;
    deps.refreshStats();
  }

  /** 关闭详情：清掉暂存，再交给父级收尾。 */
  function closeDetail(): void {
    detached.value = null;
    deps.closeEntry();
  }

  return { selected, applyUpdated, closeDetail, hydrateSelected };
}
