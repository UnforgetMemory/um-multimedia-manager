/**
 * media 主体表行 ↔ MediaEntitySnapshot（领域快照）的显式映射（纯函数；JSON 列容错解析）。
 *
 * 与 `./record-rows` 同纪律同分工：读取侧容错口径一致——损坏 JSON 视为缺席
 * （genres → []、sources → undefined），绝不抛错中断读路径；深度字段校验
 * 归 ingest/编辑边界负责。序列化形状的单一事实来源在 domain
 * （`@umm/domain/media/media-entity` 的 MediaEntitySnapshot）；本层只做
 * 行 ↔ 快照的列投影，不含业务语义（locked 的采集侧跳过、provenance 决胜
 * 分属 W-D 编排层与 `@umm/domain/media/media-merge`）。
 */
import type { MediaEntitySnapshot } from '@umm/domain/media/media-entity';
import type { MediaEpisode, MediaSeason } from '@umm/domain/media/media-season';

/** media 表行（列名即字段名；JSON 列存 TEXT；locked 为 0/1 整型）。 */
export interface MediaRow {
  id: string;
  kind: string;
  title: string | null;
  originalTitle: string | null;
  year: number | null;
  summary: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  genres: string;
  runtime: number | null;
  seasons: string | null;
  sources: string | null;
  origin: string | null;
  primaryPlatform: string | null;
  status: number;
  rating: number;
  comment: string | null;
  locked: number;
  lockedAt: string | null;
  schemaVersion: number | null;
  recordVersion: number | null;
  updatedAt: string;
}

export function toMediaRow(snapshot: MediaEntitySnapshot): MediaRow {
  return {
    id: snapshot.id,
    kind: snapshot.kind,
    title: snapshot.title ?? null,
    originalTitle: snapshot.originalTitle ?? null,
    year: snapshot.year ?? null,
    summary: snapshot.summary ?? null,
    posterUrl: snapshot.posterUrl ?? null,
    backdropUrl: snapshot.backdropUrl ?? null,
    genres: JSON.stringify(snapshot.genres),
    runtime: snapshot.runtime ?? null,
    seasons:
      snapshot.seasons && snapshot.seasons.length > 0 ? JSON.stringify(snapshot.seasons) : null,
    sources: snapshot.sources ? JSON.stringify(snapshot.sources) : null,
    origin: snapshot.origin ?? null,
    primaryPlatform: snapshot.primaryPlatform ?? null,
    status: snapshot.status,
    rating: snapshot.rating,
    comment: snapshot.comment ?? null,
    locked: snapshot.locked ? 1 : 0,
    lockedAt: snapshot.lockedAt ?? null,
    schemaVersion: snapshot.schemaVersion ?? null,
    recordVersion: null,
    updatedAt: snapshot.updatedAt,
  };
}

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSeasons(value: unknown): MediaSeason[] {
  if (!Array.isArray(value)) return [];
  const out: MediaSeason[] = [];
  for (const item of value) {
    if (!isPlainObject(item)) continue;
    const number = item.number;
    const episodeCount = item.episodeCount;
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 0) continue;
    if (typeof episodeCount !== 'number' || !Number.isInteger(episodeCount) || episodeCount < 0)
      continue;
    const season: MediaSeason = { number, episodeCount };
    if (typeof item.title === 'string' && item.title.trim() !== '') season.title = item.title;
    if (typeof item.posterUrl === 'string') season.posterUrl = item.posterUrl;
    if (
      typeof item.status === 'number' &&
      Number.isInteger(item.status) &&
      item.status >= 0 &&
      item.status <= 3
    ) {
      season.status = item.status;
    }
    if (Array.isArray(item.episodes)) {
      const episodes = [];
      for (const episode of item.episodes) {
        if (!isPlainObject(episode)) continue;
        const number = episode.number;
        if (typeof number !== 'number' || !Number.isInteger(number) || number < 0) continue;
        const parsed: MediaEpisode = { number };
        if (typeof episode.title === 'string' && episode.title.trim() !== '')
          parsed.title = episode.title;
        if (typeof episode.posterUrl === 'string') parsed.posterUrl = episode.posterUrl;
        if (
          typeof episode.status === 'number' &&
          Number.isInteger(episode.status) &&
          episode.status >= 0 &&
          episode.status <= 3
        ) {
          parsed.status = episode.status;
        }
        episodes.push(parsed);
      }
      if (episodes.length > 0) season.episodes = episodes;
    }
    out.push(season);
  }
  return out;
}

function parseStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

export function fromMediaRow(row: MediaRow): MediaEntitySnapshot {
  const sourcesRaw = parseJson(row.sources);

  const snapshot: MediaEntitySnapshot = {
    id: row.id,
    kind: row.kind as MediaEntitySnapshot['kind'],
    status: row.status,
    rating: row.rating,
    genres: parseStringArray(parseJson(row.genres)),
    locked: row.locked === 1,
    updatedAt: row.updatedAt,
  };
  if (row.title !== null) snapshot.title = row.title;
  if (row.originalTitle !== null) snapshot.originalTitle = row.originalTitle;
  if (row.year !== null) snapshot.year = row.year;
  if (row.summary !== null) snapshot.summary = row.summary;
  if (row.posterUrl !== null) snapshot.posterUrl = row.posterUrl;
  if (row.backdropUrl !== null) snapshot.backdropUrl = row.backdropUrl;
  if (row.runtime !== null) snapshot.runtime = row.runtime;
  if (row.seasons !== null) {
    const seasons = parseSeasons(parseJson(row.seasons));
    if (seasons.length > 0) snapshot.seasons = seasons;
  }
  if (isPlainObject(sourcesRaw)) {
    snapshot.sources = sourcesRaw as MediaEntitySnapshot['sources'];
  }
  if (row.origin !== null) snapshot.origin = row.origin;
  if (row.primaryPlatform !== null) snapshot.primaryPlatform = row.primaryPlatform;
  if (row.comment !== null) snapshot.comment = row.comment;
  if (row.lockedAt !== null) snapshot.lockedAt = row.lockedAt;
  if (row.schemaVersion !== null) snapshot.schemaVersion = row.schemaVersion;
  if (row.recordVersion !== null) snapshot.recordVersion = row.recordVersion;
  return snapshot;
}
