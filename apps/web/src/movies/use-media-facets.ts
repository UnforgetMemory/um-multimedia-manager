/**
 * 筛选面板 facets（ADR-127）：年份选项来自服务端聚合，而不是「已加载页」。
 *
 * 库超过单页时，客户端从 entries 统计年份会漏掉未加载年份；本 composable 只负责
 * 按当前 kind 取 facets、丢弃过期响应，失败时保持空选项。
 * 年份筛选本身由 useMediaServerFilters 的签名 watch 触发重取。
 *
 * 直接 fetch 而不是走 MoviesApi：本模块被按需筛选 Modal 引用，放懒加载 chunk 后
 * 首屏不背 facets 代码（ADR-038）；`load` 仅供单测注入。
 */
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { MediaFacetsResponse } from '@umm/contracts/api-media';
import { fetchWithTimeout, READ_TIMEOUT_MS } from '../http-timeout';
import type { MediaKind } from './use-media-filters';

export interface MediaFacetsState {
  facets: Ref<MediaFacetsResponse>;
  yearOptions: ComputedRef<Array<{ value: string; label: string }>>;
  platformOptions: ComputedRef<Array<{ value: string; label: string }>>;
  reload: () => Promise<void>;
}

async function loadFacets(kind: MediaKind): Promise<MediaFacetsResponse> {
  const response = await fetchWithTimeout(
    `/api/media/facets?kind=${encodeURIComponent(kind)}`,
    {},
    READ_TIMEOUT_MS,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as MediaFacetsResponse;
}

export function useMediaFacets(options: {
  kind: () => MediaKind;
  /** 测试注入；默认走同源 `/api/media/facets`。 */
  load?: (kind: MediaKind) => Promise<MediaFacetsResponse>;
}): MediaFacetsState {
  const facets = ref<MediaFacetsResponse>({ genres: [], years: [], platforms: [] });
  let generation = 0;

  async function reload(): Promise<void> {
    const ticket = ++generation;
    const kind = options.kind();
    try {
      const result = await (options.load ?? loadFacets)(kind);
      if (ticket !== generation) return;
      facets.value = result;
    } catch {
      if (ticket !== generation) return;
      facets.value = { genres: [], years: [], platforms: [] };
    }
  }

  watch(options.kind, () => void reload(), { immediate: true });

  const yearOptions = computed(() =>
    facets.value.years.map((year) => ({ value: String(year.year), label: String(year.year) })),
  );
  const platformOptions = computed(() =>
    facets.value.platforms.map((platform) => ({
      value: platform.platform,
      label: platform.platform,
    })),
  );

  return { facets, yearOptions, platformOptions, reload };
}
