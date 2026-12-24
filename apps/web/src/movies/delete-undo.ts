/**
 * 删除撤销（ADR-130）：用删除前的完整条目快照重建 media + links + marks。
 *
 * 为什么不恢复 id/recordVersion：删除是硬删除（ADR-123），重建是新主体；provider link
 * 已随删除释放，因此同一快照可重新占用。锁定行在创建后补一次 `locked` 更新。
 * 纯映射/请求构造可单测；HTTP 由 MoviesApi 注入。
 */
import type { MediaCreateRequest, MediaEntryResponse } from '@umm/contracts/api-media';
import type { MoviesApi } from './api';

/** 从删除前条目构造创建请求；空值/null 不下发，避免 server 契约拒绝。 */
export function buildRecreateRequest(entry: MediaEntryResponse): MediaCreateRequest {
  const m = entry.media;
  const request: MediaCreateRequest = { kind: m.kind };
  if (typeof m.title === 'string' && m.title !== '') request.title = m.title;
  if (typeof m.originalTitle === 'string' && m.originalTitle !== '') {
    request.originalTitle = m.originalTitle;
  }
  if (typeof m.year === 'number') request.year = m.year;
  if (typeof m.summary === 'string' && m.summary !== '') request.summary = m.summary;
  if (typeof m.posterUrl === 'string' && m.posterUrl !== '') request.posterUrl = m.posterUrl;
  if (typeof m.backdropUrl === 'string' && m.backdropUrl !== '') {
    request.backdropUrl = m.backdropUrl;
  }
  if (m.genres.length > 0) request.genres = [...m.genres];
  if (typeof m.runtime === 'number' && m.runtime > 0) request.runtime = m.runtime;
  if (m.seasons.length > 0) request.seasons = m.seasons;
  if (m.status > 0) request.status = m.status;
  if (m.rating > 0) request.rating = m.rating;
  if (typeof m.comment === 'string' && m.comment !== '') request.comment = m.comment;
  if (entry.links.length > 0) {
    request.links = entry.links.map((link) => ({
      platform: link.platform,
      providerId: link.providerId,
      ...(typeof link.store !== 'string' ? {} : { store: link.store }),
      ...(typeof link.storeKey !== 'string' ? {} : { storeKey: link.storeKey }),
    }));
  }
  return request;
}

/**
 * 重建删除前条目：
 * 1. createMedia（links 已释放；若他人抢占 → 409 由调用方反馈）；
 * 2. 若原条目 locked，补一次 update（create 请求无 locked 字段）；
 * 3. setMediaMarks 恢复标注（marks 定义未随删除移除）。
 */
export async function recreateDeletedMedia(
  api: MoviesApi,
  entry: MediaEntryResponse,
): Promise<MediaEntryResponse> {
  let current = await api.createMedia(buildRecreateRequest(entry));
  if (entry.media.locked) {
    current = await api.updateMedia(current.media.id, {
      expectedVersion: current.media.recordVersion,
      locked: true,
    });
  }
  if (entry.marks.length > 0) {
    await api.setMediaMarks(
      current.media.id,
      entry.marks.map((mark) => mark.id),
    );
    current = { ...current, marks: entry.marks };
  }
  return current;
}
