/**
 * 新建条目（MoviesView 专用）的请求与落位编排。
 *
 * 从 MoviesView 抽出：视图已贴近 600 行守卫，而这段逻辑（幂等键复用 + 落位决策 +
 * 「筛选下仍要能确认创建结果」）是独立可测的。
 */
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import type { MoviesApi } from './api';
import { createdPlacement } from './created-entry';
import {
  createMediaRequest,
  resolveCreateOperation,
  type CreateFormInput,
  type PendingCreateOperation,
} from './create-operation';
import type { MediaFilters } from './use-media-filters';

export interface CreateEntryDeps {
  api: MoviesApi;
  filters: MediaFilters;
  /** 当前列表（用于判断创建后是否已在结果里）。 */
  getEntries: () => readonly MediaEntryResponse[];
  setEntries: (next: MediaEntryResponse[]) => void;
  /** 权威 total（bump 时 +1）。 */
  bumpTotal: () => void;
  /** 重新取第一页（排序/筛选生效时用）。 */
  reload: () => Promise<void>;
  setPendingOperation: (pending: PendingCreateOperation | null) => void;
  getPendingOperation: () => PendingCreateOperation | null;
}

export interface CreateEntryResult {
  created: MediaEntryResponse;
}

/**
 * 提交创建；成功后按「排序/筛选是否生效」决定落位：
 * - 无筛选 + updated 排序 → 插首位并 +1（省一次往返）；
 * - 否则 → 重新取第一页（服务端权威），若新条目被筛掉仍插首位以便用户确认。
 */
export async function submitCreateEntry(
  deps: CreateEntryDeps,
  form: CreateFormInput,
): Promise<CreateEntryResult> {
  const request = createMediaRequest(form);
  const resolved = resolveCreateOperation(deps.getPendingOperation(), request);
  deps.setPendingOperation(resolved.pending);
  const created = await deps.api.createMedia({ ...request, operationId: resolved.operationId });
  deps.setPendingOperation(null);

  const placement = createdPlacement(deps.filters);
  if (placement.prepend) {
    deps.setEntries([created, ...deps.getEntries()]);
    if (placement.bumpTotal) deps.bumpTotal();
    return { created };
  }
  await deps.reload();
  if (!deps.getEntries().some((entry) => entry.media.id === created.media.id)) {
    deps.setEntries([created, ...deps.getEntries()]);
  }
  return { created };
}
