/**
 * marks 应用操作层（ADR-032 D2/D3，2026-10-16）。
 *
 * 写入权威 = server（编辑侧）；Web CRUD 经本层编排：定义的增改删走 domain
 * `MarkDef` 值对象校验（名称/颜色单行短文本、长度上限——与 HTTP 边界的 zod
 * 契约同口径，两侧规则须同步演进），打标走「media 存在性 + markId 全校验 +
 * 事务 diff」三关。marks **不受 media 行锁限制**（D3：锁定冻结采集可覆盖字段，
 * 不冻结用户的组织行为；采集路径不写 marks，两类写入无交汇）。
 */
import { MarkDef } from '@umm/domain/marks/mark-def';
import type { MarkDefSnapshot } from '@umm/domain/marks/mark-def';
import { MediaNotFoundError, SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';

/** mark 不存在（路由层译 404）。 */
export class MarkNotFoundError extends Error {
  constructor(id: string) {
    super(`mark not found: ${id}`);
    this.name = 'MarkNotFoundError';
  }
}

/** setMediaMarks 携带未知 markId（路由层译 400，携清单）。 */
export class UnknownMarkError extends Error {
  readonly unknownIds: readonly string[];

  constructor(unknownIds: readonly string[]) {
    super(`unknown mark ids: ${unknownIds.join(', ')}`);
    this.name = 'UnknownMarkError';
    this.unknownIds = unknownIds;
  }
}

/** 定义 + 使用计数（列表/筛选面）。 */
export interface MarkSummary extends MarkDefSnapshot {
  usageCount: number;
}

export class MarksApplicationService {
  private readonly marks: SqliteMarkRepository;
  private readonly media: SqliteMediaRepository;

  constructor(marks: SqliteMarkRepository, media: SqliteMediaRepository) {
    this.marks = marks;
    this.media = media;
  }

  listMarks(): MarkSummary[] {
    return this.marks.listMarksWithUsage().map(({ mark, usageCount }) => ({ ...mark, usageCount }));
  }

  /** 新建定义；operationId 已登记时返回已创建定义（重放幂等）。 */
  findMarkOperation(operationId: string): { markId: string } | null {
    return this.marks.findOperation(operationId);
  }

  findMarkById(id: string): MarkDefSnapshot | null {
    return this.marks.findMarkById(id);
  }

  /** 新建定义（MarkDef.create 校验；非法名称/颜色抛 RangeError——路由译 400）。 */
  createMark(
    input: { name: string; color?: string | null },
    operationId?: string,
  ): MarkDefSnapshot {
    if (operationId !== undefined) {
      const applied = this.marks.findOperation(operationId);
      if (applied) {
        const current = this.marks.findMarkById(applied.markId);
        if (current) return current;
      }
    }
    const def = MarkDef.create({ name: input.name, color: input.color ?? undefined });
    this.marks.insertMark(def.toSnapshot(), operationId);
    return def.toSnapshot();
  }

  /** 改名/改色（键缺席 = 不动；color 传 null = 清空）。不存在 → MarkNotFoundError。 */
  updateMark(
    id: string,
    patch: { name?: string; color?: string | null },
    operationId?: string,
  ): MarkDefSnapshot {
    if (operationId !== undefined) {
      const applied = this.marks.findOperation(operationId);
      // 同一 operationId 重放：目标定义仍在则直接返回当前值（不再改一次）。
      if (applied && applied.markId === id) {
        const replayed = this.marks.findMarkById(id);
        if (replayed) return replayed;
      }
    }
    const current = this.marks.findMarkById(id);
    if (!current) throw new MarkNotFoundError(id);
    const def = MarkDef.fromSnapshot(current);
    if (!def) throw new MarkNotFoundError(id); // 存量行损坏——按不存在处理（fail-closed）
    let next = def;
    if (patch.name !== undefined) next = next.withName(patch.name);
    if (patch.color !== undefined) next = next.withColor(patch.color ?? undefined);
    this.marks.updateMark(next.toSnapshot(), operationId);
    return next.toSnapshot();
  }

  /**
   * 删除定义（级联删链接）；返回是否确有删除 + 删除前受影响的媒体 id。
   * 受影响媒体用于 Web 端「撤销删除」恢复打标关联（删除成功后才有意义）。
   */
  deleteMark(id: string): { deleted: boolean; affectedMediaIds: string[] } {
    const affectedMediaIds = this.marks.mediaIdsForMark(id);
    const deleted = this.marks.deleteMark(id);
    return { deleted, affectedMediaIds: deleted ? affectedMediaIds : [] };
  }

  marksForMedia(mediaId: string): MarkDefSnapshot[] {
    return this.marks.marksFor(mediaId);
  }

  /**
   * 整 set 打标（幂等）。三关：media 存在（404）→ markId 全已知（400 携清单）
   * → 仓储事务 diff。重复 set 同一集合 = 空 diff（无变化）。
   */
  setMediaMarks(mediaId: string, markIds: readonly string[], at: string): MarkDefSnapshot[] {
    if (!this.media.findById(mediaId)) {
      throw new MediaNotFoundError(mediaId);
    }
    const unique = [...new Set(markIds)];
    const unknown = unique.filter((id) => this.marks.findMarkById(id) === null);
    if (unknown.length > 0) {
      throw new UnknownMarkError(unknown);
    }
    this.marks.setMediaMarks(mediaId, unique, at);
    return this.marks.marksFor(mediaId);
  }
}
