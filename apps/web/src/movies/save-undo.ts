/**
 * 保存撤销的纯映射：把「保存前的媒体快照」还原成 PATCH 请求的字段部分。
 *
 * 抽出为独立模块：① MovieDetail 尺寸门禁（≤600 行），② 纯函数可在单测里钉死
 * 空数组 → null、可空字段原样回写等约定；`expectedVersion` 由调用方补
 * （必须用**保存后**的新版本，才能撤销这一次保存）。
 */
import type {
  MediaEntryResponse,
  MediaSnapshot,
  MediaUpdateRequest,
} from '@umm/contracts/api-media';
import type { MoviesApi } from './api';

export type MediaRestorePayload = Omit<MediaUpdateRequest, 'expectedVersion'>;

/** 从保存前快照构造可回写的更新载荷。 */
export function restoreMediaPayload(snapshot: MediaSnapshot): MediaRestorePayload {
  return {
    title: snapshot.title,
    originalTitle: snapshot.originalTitle,
    year: snapshot.year,
    runtime: snapshot.runtime,
    // 空数组在域里等价于「无类型」：回写 null 而不是空数组（与编辑表单同口径）
    genres: snapshot.genres.length > 0 ? [...snapshot.genres] : null,
    summary: snapshot.summary,
    posterUrl: snapshot.posterUrl,
    backdropUrl: snapshot.backdropUrl,
    comment: snapshot.comment,
    status: snapshot.status,
    rating: snapshot.rating,
    locked: snapshot.locked,
    ...(snapshot.kind === 'tv'
      ? {
          seasons: snapshot.seasons.map((season) => ({
            ...season,
            ...(season.episodes
              ? { episodes: season.episodes.map((episode) => ({ ...episode })) }
              : {}),
          })),
        }
      : {}),
  };
}

/**
 * 执行一次「撤销保存」：把保存前快照写回，expectedVersion 用保存后的新版本（CAS）。
 * 失败（例如期间又被别处修改）由调用方捕获并反馈。
 */
export async function restoreMedia(
  api: MoviesApi,
  before: MediaSnapshot,
  currentVersion: number,
): Promise<MediaEntryResponse> {
  return api.updateMedia(before.id, {
    ...restoreMediaPayload(before),
    expectedVersion: currentVersion,
  });
}
