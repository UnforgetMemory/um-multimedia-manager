/**
 * Provenance 生效值解析（data-model.md §3.3；简报 `provenance-wave-brief.md` D2）。
 *
 * 写边界纯函数：给定旧记录与本次写入，按「manual 永不被采集覆盖」解析出应落库的
 * 合并记录。结构型入参（不依赖 contracts）；不改写入参（copy-on-write）。
 * origin 缺省时调用方不应调用本函数（直通 = 今日语义逐字节不变）。
 */
import { type MetadataSource, type MetadataSources } from './metadata-sources';

export interface ProvenanceApplyRecord {
  status: number;
  rating: number;
  comment?: string;
  sources?: MetadataSources;
}

/** P1 保护集：Options 手工编辑的直接对象（linkedIds/primaryPlatform 各有专门流程，不在此波）。 */
export const PROVENANCE_PROTECTED_FIELDS = ['status', 'rating', 'comment'] as const;
type ProtectedField = (typeof PROVENANCE_PROTECTED_FIELDS)[number];

/**
 * 采集写（origin 已知）的生效值解析：
 * - `old.sources[F].manual` ⇒ 保留 old 的值与旧登记（incoming 缺该字段时也必须放回——
 *   替换语义下否则手工字段会被缺省清掉）；
 * - 否则 incoming 含 F ⇒ 取 incoming 值并登记 `{ source: origin, at: now }`；
 * - incoming 无 F ⇒ 该字段与其登记一并缺省（替换语义不变）。
 * 调用方内联的 sources（caller claims，如手工路径）中非本波保护字段的登记原样保留。
 */
export function applyProvenance<T extends ProvenanceApplyRecord>(
  oldRecord: T | undefined,
  incoming: T,
  origin: string,
  now: string,
): T {
  const out: T = { ...incoming };
  const mutableOut = out as ProvenanceApplyRecord;
  const store: Record<string, MetadataSource> = { ...(incoming.sources ?? {}) };

  const resolveField = (field: ProtectedField): void => {
    const oldSource = oldRecord?.sources?.[field];
    if (oldSource?.manual === true && oldRecord) {
      // manual 保护：值与来源登记均保留旧值（显式分支规避联合键写型摩擦）。
      if (field === 'status') mutableOut.status = oldRecord.status;
      else if (field === 'rating') mutableOut.rating = oldRecord.rating;
      else mutableOut.comment = oldRecord.comment;
      store[field] = oldSource;
      return;
    }
    if (incoming[field] !== undefined) {
      store[field] = { source: origin, at: now };
    } else {
      delete store[field];
    }
  };

  for (const field of PROVENANCE_PROTECTED_FIELDS) resolveField(field);

  if (Object.keys(store).length > 0) {
    mutableOut.sources = store;
  } else {
    delete mutableOut.sources;
  }
  return out;
}
