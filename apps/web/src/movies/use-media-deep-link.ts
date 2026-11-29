/** 媒体详情深链接：URL hash ↔ 详情抽屉（含季/集层级），支持刷新/分享恢复与非当前类型条目。 */
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MediaFilters } from './use-media-filters';
import { buildMediaHash, parseMediaHash, replaceMediaHash, type MediaRoute } from './media-route';
import type { MoviesApi } from './api';

export interface MediaDeepLinkDeps {
  entries: Ref<MediaEntryResponse[]>;
  filters: MediaFilters;
  api: MoviesApi;
  reload: () => Promise<void>;
}

export interface DetailRouteChange {
  seasonIndex?: number;
  episodeNumber?: number;
}

export function useMediaDeepLink(deps: MediaDeepLinkDeps) {
  const initialRoute = typeof window === 'undefined' ? null : parseMediaHash(window.location.hash);
  const route = ref<MediaRoute | null>(initialRoute);
  const selectedId = ref<string | null>(initialRoute?.mediaId ?? null);
  if (initialRoute && typeof window !== 'undefined' && window.history.state === null) {
    // 直接打开深链接：标记为「详情根、非应用内 push」，关闭时替换基址即可。
    window.history.replaceState({ ummDepth: 0, ummDetailRoot: false }, '', window.location.href);
  }

  /** 打开详情：depth=1 且标记 detailRoot，关闭时可整体回退。 */
  function pushDetailRoute(next: MediaRoute): void {
    window.history.pushState(
      { ummDepth: 1, ummDetailRoot: true, ummMediaId: next.mediaId },
      '',
      buildMediaHash(next),
    );
    route.value = next;
  }

  /** 详情内部更深一层（季）：继承 detailRoot 标记，depth+1。 */
  function pushNestedRoute(next: MediaRoute): void {
    const state = window.history.state as { ummDepth?: number; ummDetailRoot?: boolean } | null;
    window.history.pushState(
      { ...state, ummDepth: (state?.ummDepth ?? 0) + 1, ummMediaId: next.mediaId },
      '',
      buildMediaHash(next),
    );
    route.value = next;
  }

  function replaceRoute(next: MediaRoute | null): void {
    replaceMediaHash(next);
    route.value = next;
  }

  /** 打开条目（推入 history，浏览器后退可关闭详情）。 */
  function openEntry(id: string, nested: DetailRouteChange = {}): void {
    selectedId.value = id;
    const next: MediaRoute = { mediaId: id };
    if (nested.seasonIndex !== undefined) next.seasonIndex = nested.seasonIndex;
    if (nested.episodeNumber !== undefined) next.episodeNumber = nested.episodeNumber;
    pushDetailRoute(next);
  }

  /** 关闭详情：应用内打开的详情整体回退到打开前；直接深链接则替换基址。 */
  function closeEntry(): void {
    const state = window.history.state as { ummDepth?: number; ummDetailRoot?: boolean } | null;
    const depth = state?.ummDepth ?? 0;
    if (depth > 0 && state?.ummDetailRoot) {
      window.history.go(-depth);
      return;
    }
    selectedId.value = null;
    replaceRoute(null);
  }

  /** 详情内部季/集导航：更深 → push；返回季根且此前是 push 的 → history.back()。 */
  function updateRoute(change: DetailRouteChange): void {
    if (selectedId.value === null) return;
    const current = route.value;
    const next: MediaRoute = { mediaId: selectedId.value };
    if (change.seasonIndex !== undefined) next.seasonIndex = change.seasonIndex;
    if (change.episodeNumber !== undefined) next.episodeNumber = change.episodeNumber;
    const parentTransition = current?.seasonIndex !== undefined && next.seasonIndex === undefined;
    const depth = (window.history.state as { ummDepth?: number } | null)?.ummDepth ?? 0;
    if (parentTransition) {
      if (depth > 0) {
        window.history.back();
        return;
      }
      replaceRoute(next);
      return;
    }
    pushNestedRoute(next);
  }

  async function openMediaDeepLink(target: MediaRoute): Promise<void> {
    if (deps.entries.value.some((entry) => entry.media.id === target.mediaId)) {
      selectedId.value = target.mediaId;
      route.value = target;
      return;
    }
    try {
      const entry = await deps.api.fetchMediaDetail(target.mediaId);
      deps.filters.kind = entry.media.kind;
      await deps.reload();
      /**
       * reload 会用**列表形状**（季摘要，§116）覆盖条目——深链接手里已有全量详情，
       * 必须用它替换列表里那条，否则详情拿到的是摘要（集墙无标题、无逐集状态）。
       */
      const index = deps.entries.value.findIndex((item) => item.media.id === target.mediaId);
      if (index >= 0) {
        const next = deps.entries.value.slice();
        next[index] = entry;
        deps.entries.value = next;
      } else {
        deps.entries.value = [entry, ...deps.entries.value];
      }
      selectedId.value = target.mediaId;
      route.value = target;
    } catch {
      // 无法解析的深链接：清掉 hash，避免地址栏长期指向不存在的条目。
      selectedId.value = null;
      replaceRoute(null);
    }
  }

  /** 首屏列表加载完成后调用：恢复 URL 指向的详情（entry 可能不在当前类型页内）。 */
  function restoreDeepLink(): Promise<void> {
    const parsed = typeof window === 'undefined' ? null : parseMediaHash(window.location.hash);
    return parsed ? openMediaDeepLink(parsed) : Promise.resolve();
  }

  /** 地址栏/历史前进后退：URL 已是权威，不再回写 history。 */
  function applyLocation(): void {
    const parsed = parseMediaHash(window.location.hash);
    if (parsed === null) {
      selectedId.value = null;
      route.value = null;
      return;
    }
    if (parsed.mediaId !== selectedId.value) {
      void openMediaDeepLink(parsed);
      return;
    }
    route.value = parsed;
  }

  function onLocationChange(): void {
    applyLocation();
  }

  onMounted(() => {
    window.addEventListener('popstate', onLocationChange);
    window.addEventListener('hashchange', onLocationChange);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('popstate', onLocationChange);
    window.removeEventListener('hashchange', onLocationChange);
  });

  return {
    selectedId,
    route,
    openEntry,
    closeEntry,
    updateRoute,
    restoreDeepLink,
  };
}
