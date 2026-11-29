/**
 * media 线的 HTTP 出站归一化（ADR-031 W-E 线形契约的唯一出口）。
 *
 * 背景：仓储快照（`MediaEntitySnapshot`）的可空字段是**可选**的，null 时直接不写 key；
 * 而线形契约 `MediaSnapshot`（@umm/contracts/api-media）要求这些字段**存在且为 null**。
 * 二者不一致曾导致前端拿到 `undefined`：`MovieDetail` 里 `runtime === null ? '' : String(runtime)`
 * 把 undefined 变成字符串 `'undefined'` → 数字输入显示为空、保存被校验拦下（真实回归）。
 *
 * 应用层（@umm/application）按 ADR-031 D6 不允许 import contracts（线形校验在 HTTP 边界），
 * 因此归一化放在 server 的 HTTP 边界，作为出站响应的单一事实源。
 */
import type { MediaSnapshot, MediaEntryResponse, MediaLink } from '@umm/contracts/api-media';
import type { MediaEntitySnapshot } from '@umm/domain/media/media-entity';
import type { MediaWithLinks } from '@umm/application/media-ops';
import { summarizeSeasons } from './media-summary';

/** 快照 → 线形（可空字段显式 null；数组字段显式 []）。 */
export function toMediaSnapshot(snapshot: MediaEntitySnapshot): MediaSnapshot {
  return {
    id: snapshot.id,
    kind: snapshot.kind,
    title: snapshot.title ?? null,
    originalTitle: snapshot.originalTitle ?? null,
    year: snapshot.year ?? null,
    summary: snapshot.summary ?? null,
    posterUrl: snapshot.posterUrl ?? null,
    backdropUrl: snapshot.backdropUrl ?? null,
    genres: [...(snapshot.genres ?? [])],
    runtime: snapshot.runtime ?? null,
    seasons: (snapshot.seasons ?? []).map((season) => ({
      ...season,
      ...(season.episodes ? { episodes: season.episodes.map((episode) => ({ ...episode })) } : {}),
    })),
    status: snapshot.status,
    rating: snapshot.rating,
    comment: snapshot.comment ?? null,
    locked: snapshot.locked,
    lockedAt: snapshot.lockedAt ?? null,
    primaryPlatform: snapshot.primaryPlatform ?? null,
    sources: snapshot.sources ? { ...snapshot.sources } : null,
    schemaVersion: snapshot.schemaVersion ?? null,
    recordVersion: snapshot.recordVersion ?? 0,
    updatedAt: snapshot.updatedAt,
  };
}

/**
 * **列表用**的条目 → 线形：seasons 瘦身为摘要（去掉逐集明细）。
 *
 * 为什么不复用 `toMediaEntryResponse`：列表页 200 条 × 每部剧集完整分集明细，
 * 实测可达数 MB（§116）；而卡片只需要进度数字。详情仍用全量版本。
 */
export function toMediaEntrySummary(entry: MediaWithLinks): MediaEntryResponse {
  const full = toMediaEntryResponse(entry);
  return {
    ...full,
    media: {
      ...full.media,
      seasons: summarizeSeasons(full.media.seasons),
      // 显式标记形状：消费方据此决定是否需要拉详情（不靠猜测）
      seasonsOmitted: true,
    },
  };
}

/** 条目 → 线形（media 归一 + 链接/标注的 null 字段补齐）。 */
export function toMediaEntryResponse(entry: MediaWithLinks): MediaEntryResponse {
  return {
    media: toMediaSnapshot(entry.media),
    links: entry.links.map((link): MediaLink => ({
      platform: link.platform,
      providerId: link.providerId,
      store: link.store ?? null,
      storeKey: link.storeKey ?? null,
      updatedAt: link.updatedAt,
    })),
    marks: entry.marks.map((mark) => ({
      id: mark.id,
      name: mark.name,
      ...(mark.color === undefined ? {} : { color: mark.color }),
      createdAt: mark.createdAt,
    })),
  };
}
