/**
 * media 字段级冲突合并（ADR-031 D4，2026-10-16）。
 *
 * 三态模型：`manual`（用户编辑）/ `collected`（采集值）/ `absent`（无值无登记）。
 * 决胜规则（D4 原文）：
 * - manual ⊕ collected → **manual 胜**（无论时间先后——用户观点不被机器覆盖）；
 * - collected ⊕ collected → `at` **晚者胜**（同时刻不换手，保持现值）；
 * - manual ⊕ manual → `at` **晚者胜**（同时刻不换手）；
 * - 任一侧 absent → 另一侧原样胜出（absent ⊕ X = X）。
 *
 * 「manual」的判定单一事实来源 = 来源串字面 `'manual'`（与 `manualSource()` 构造器
 * 与 contracts 的 `mediaSourceStampSchema.manual` 同口径）；`sources[field].manual`
 * 为 true 时同样判 manual（读侧兼容旧登记）。
 *
 * 纯函数、结构型入参、不改写入参（copy-on-write）——与 `provenance-apply.ts` 同纪律。
 * 行级 origin/locked 不参与本合并（结构性字段，由应用层单独裁决）。
 */
import type { MetadataSource } from '../record/metadata-sources';
import { MediaEntity, type MediaEntitySnapshot } from './media-entity';

/** 参与合并的字段集（D4：元数据 + 主体级追踪字段；kind/id/锁定/来源不在内）。 */
export const MEDIA_MERGE_FIELDS = [
  'title',
  'originalTitle',
  'year',
  'summary',
  'posterUrl',
  'backdropUrl',
  'genres',
  'runtime',
  'seasons',
  'status',
  'rating',
  'comment',
] as const;
export type MediaMergeField = (typeof MEDIA_MERGE_FIELDS)[number];

/** 一次字段写入的候选（采集批的一项，或手工编辑的一个字段）。 */
export interface MediaFieldCandidate<V> {
  value: V;
  /** 写入来源：`'manual'`（用户编辑）或平台 id（采集）。 */
  source: string;
  /** 写入时间（ISO-8601）；同类相撞时的决胜轴。 */
  at: string;
}

/** 一侧字段的现状（值 + 来源登记；登记缺席 = 有值无 provenance）。 */
export interface MediaFieldCurrent<V> {
  value: V;
  registration: MetadataSource | undefined;
}

/** 单字段合并结果。`undefined` = 两侧皆缺席（字段不存在）。 */
export interface MediaFieldOutcome<V> {
  value: V;
  /** 胜出方来源登记（现值无登记且胜出时可为 undefined）。 */
  registration: MetadataSource | undefined;
  /** 是否发生换手（false = 保持现状，调用方可跳过写入）。 */
  changed: boolean;
}

function isManualSource(source: string | undefined): boolean {
  return source === 'manual';
}

/**
 * 单字段决胜（D4 规则表）。任一侧缺席 ⇒ 另一侧原样胜出且 `changed = false`
 * （无碰撞即无决胜——缺席方不构成写入）。
 */
export function resolveMediaField<V>(
  current: MediaFieldCurrent<V> | undefined,
  incoming: MediaFieldCandidate<V> | undefined,
): MediaFieldOutcome<V> | undefined {
  if (incoming === undefined) {
    if (current === undefined) return undefined;
    return { value: current.value, registration: current.registration, changed: false };
  }
  if (current === undefined) {
    return {
      value: incoming.value,
      registration: stamp(incoming),
      changed: true,
    };
  }
  const currentManual =
    current.registration?.manual === true || isManualSource(current.registration?.source);
  const incomingManual = isManualSource(incoming.source);
  if (currentManual !== incomingManual) {
    // 异类相撞：manual 胜（采集永不覆盖 manual；manual 覆盖 collected）。
    const winnerIsCurrent = currentManual;
    return winnerIsCurrent
      ? { value: current.value, registration: current.registration, changed: false }
      : { value: incoming.value, registration: stamp(incoming), changed: true };
  }
  // 同类相撞：at 晚者胜；同时刻不换手（保持现值，防抖）。
  const currentAt = current.registration?.at ?? '';
  if (incoming.at > currentAt) {
    return { value: incoming.value, registration: stamp(incoming), changed: true };
  }
  return { value: current.value, registration: current.registration, changed: false };
}

function stamp(candidate: MediaFieldCandidate<unknown>): MetadataSource {
  const manual = isManualSource(candidate.source);
  return manual
    ? { source: 'manual', at: candidate.at, manual: true }
    : { source: candidate.source, at: candidate.at };
}

/** 一次主体级合并的写入面（采集批项 / 手工补丁）。 */
export interface MediaMergeInput {
  /** 本次携带的字段（键缺席 = 不改动）。 */
  fields: Partial<Pick<MediaEntitySnapshot, MediaMergeField>>;
  /** 写入来源：`'manual'` 或平台 id（作用于本次携带的全部字段）。 */
  source: string;
  /** 写入时间（ISO-8601）。 */
  at: string;
}

function genresEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function seasonsEqual(
  a: readonly { number: number; title?: string; episodeCount: number }[],
  b: readonly { number: number; title?: string; episodeCount: number }[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (season, index) =>
        season.number === b[index]?.number &&
        season.episodeCount === b[index]?.episodeCount &&
        (season.title ?? '') === (b[index]?.title ?? ''),
    )
  );
}

function fieldValueEqual(
  field: MediaMergeField,
  a: MediaEntitySnapshot,
  b: MediaEntitySnapshot,
): boolean {
  if (field === 'genres') return genresEqual(a.genres, b.genres);
  if (field === 'seasons') return seasonsEqual(a.seasons ?? [], b.seasons ?? []);
  return a[field] === b[field];
}

/**
 * 主体级合并（D4 的可执行形态）：逐字段决胜，产出新聚合根。
 *
 * - 无任何字段换手（含值相同的迟到写入）⇒ **原样返回同一实例**（引用相等），
 *   调用方据此跳过版本推进——同记录线「内容未变保持原版本」纪律；
 * - `locked = true` 的行**不在此处豁免**：豁免是 ingest 编排决策（W-D），
 *   本函数保持纯决胜语义（手工路径同样经此合并，不能被锁误伤）。
 */
export function mergeMediaEntity(current: MediaEntity, incoming: MediaMergeInput): MediaEntity {
  const currentSnapshot = current.toSnapshot();
  const nextSnapshot: MediaEntitySnapshot = {
    ...currentSnapshot,
    genres: [...currentSnapshot.genres],
  };
  const nextSources: Record<string, MetadataSource> = { ...(currentSnapshot.sources ?? {}) };
  let anyChanged = false;

  for (const field of MEDIA_MERGE_FIELDS) {
    if (!(field in incoming.fields)) continue;
    const candidateValue = incoming.fields[field];
    if (candidateValue === undefined) continue;
    const outcome = resolveMediaField(
      { value: currentSnapshot[field], registration: currentSnapshot.sources?.[field] },
      { value: candidateValue, source: incoming.source, at: incoming.at },
    );
    if (outcome === undefined || !outcome.changed) continue;
    // 值未变不换手：防周期采集把相同值反复写成新实体（同记录线
    // rowsEqualExceptVersion 纪律）；来源登记只随值变化推进。
    if (fieldValueEqual(field, { ...currentSnapshot, [field]: outcome.value }, currentSnapshot)) {
      continue;
    }
    const mutable = nextSnapshot as unknown as Record<string, unknown>;
    mutable[field] =
      field === 'genres'
        ? [...(candidateValue as readonly string[])]
        : field === 'seasons'
          ? (
              candidateValue as readonly { number: number; title?: string; episodeCount: number }[]
            ).map((season) => ({ ...season }))
          : candidateValue;
    if (outcome.registration !== undefined) {
      nextSources[field] = outcome.registration;
    } else {
      delete nextSources[field];
    }
    anyChanged = true;
  }

  if (!anyChanged) return current;

  if (Object.keys(nextSources).length > 0) {
    nextSnapshot.sources = nextSources;
  } else {
    delete nextSnapshot.sources;
  }
  nextSnapshot.updatedAt = incoming.at;
  return MediaEntity.fromSnapshot(nextSnapshot);
}
