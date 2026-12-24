/**
 * 内置服务流：把「校验后的输入」编排为「持久化 + 事件扇出」。
 *
 * 每条流 = 一个可插拔业务编排单元；routes 只做边界校验并调用 flow.run，
 * 因此新增业务模块时路由骨架不变（中台可扩展性的落点）。
 */
import type { StoreRecordSnapshot } from '@umm/contracts/data';
import type { MediaBackupImportResult, MediaBackupResponse } from '@umm/contracts/api-media';
import type {
  MediaCreateInput,
  MediaIngestEntryInput,
  MediaUpdateInput,
} from '@umm/application/media-ops';
import type { MarkDefSnapshot } from '@umm/domain/marks/mark-def';
import { ProviderLinkConflictError } from '@umm/database/media-repository';
import { FlowRegistry } from './registry';

export interface RecordUpsertInput {
  store: string;
  entries: Array<{ key: string; record: StoreRecordSnapshot }>;
}

export interface RecordSyncInput extends RecordUpsertInput {}

export interface MediaIngestFlowInput {
  origin: string;
  entries: readonly MediaIngestEntryInput[];
}

export interface MediaCreateFlowInput {
  input: MediaCreateInput;
  at: string;
}

export interface MediaUpdateFlowInput {
  id: string;
  input: MediaUpdateInput;
  at: string;
}

export interface MediaDeleteFlowInput {
  id: string;
  expectedVersion: number;
}

export interface MediaImportFlowInput {
  backup: MediaBackupResponse;
  at: string;
}

export interface MarksSetFlowInput {
  id: string;
  markIds: readonly string[];
  at: string;
}

function backupEntryToCreateInput(entry: MediaBackupResponse['media'][number]): MediaCreateInput {
  const m = entry.media;
  return {
    kind: m.kind,
    ...(m.title === null || m.title === '' ? {} : { title: m.title }),
    ...(m.originalTitle === null || m.originalTitle === ''
      ? {}
      : { originalTitle: m.originalTitle }),
    ...(m.year === null ? {} : { year: m.year }),
    ...(m.summary === null || m.summary === '' ? {} : { summary: m.summary }),
    ...(m.posterUrl === null ? {} : { posterUrl: m.posterUrl }),
    ...(m.backdropUrl === null ? {} : { backdropUrl: m.backdropUrl }),
    ...(m.genres === undefined || m.genres.length === 0 ? {} : { genres: m.genres }),
    ...(m.runtime === null || m.runtime === 0 ? {} : { runtime: m.runtime }),
    ...(m.seasons === undefined || m.seasons.length === 0 ? {} : { seasons: m.seasons }),
    ...(m.status === 0 ? {} : { status: m.status }),
    ...(m.rating === 0 ? {} : { rating: m.rating }),
    ...(m.comment === null || m.comment === '' ? {} : { comment: m.comment }),
    ...(entry.links.length === 0
      ? {}
      : {
          links: entry.links.map((link) => ({
            platform: link.platform,
            providerId: link.providerId,
            ...(link.store === null ? {} : { store: link.store }),
            ...(link.storeKey === null ? {} : { storeKey: link.storeKey }),
          })),
        }),
  };
}

export function registerBuiltinFlows(registry: FlowRegistry): void {
  registry.register<RecordUpsertInput, { accepted: number }>(
    'ingest.records.upsert',
    ({ store, entries }, ctx) => {
      let accepted = 0;
      for (const { key, record } of entries) {
        ctx.repo.upsert(store, key, record);
        accepted += 1;
      }
      ctx.events.emit('records.upserted', { store, accepted });
      return { accepted };
    },
  );

  registry.register<RecordSyncInput, { accepted: number; removed: number }>(
    'ingest.records.sync',
    ({ store, entries }, ctx) => {
      const result = ctx.repo.syncStore(store, entries);
      ctx.events.emit('records.synced', {
        store,
        accepted: result.accepted,
        removed: result.removed,
      });
      // wire 兼容：旧端点只返回 accepted/removed（unchanged 是仓库内部统计）。
      return { accepted: result.accepted, removed: result.removed };
    },
  );

  registry.register<MediaIngestFlowInput, unknown>('ingest.media', ({ origin, entries }, ctx) => {
    const result = ctx.media.ingestCollected(origin, entries);
    ctx.events.emit('media.ingested', { origin, count: entries.length });
    return result;
  });

  registry.register<MediaCreateFlowInput, { id: string }>('media.create', ({ input, at }, ctx) => {
    const created = ctx.media.createMedia(input, at);
    ctx.events.emit('media.created', { id: created.id });
    return { id: created.id };
  });

  registry.register<MediaUpdateFlowInput, { id: string }>(
    'media.update',
    ({ id, input, at }, ctx) => {
      ctx.media.updateMedia(id, input, at);
      ctx.events.emit('media.updated', { id });
      return { id };
    },
  );

  registry.register<MarksSetFlowInput, MarkDefSnapshot[]>(
    'marks.set',
    ({ id, markIds, at }, ctx) => {
      const marks = ctx.marks.setMediaMarks(id, markIds, at);
      ctx.events.emit('marks.set', { id, count: marks.length });
      return marks;
    },
  );

  registry.register<MediaDeleteFlowInput, { deleted: boolean }>(
    'media.delete',
    ({ id, expectedVersion }, ctx) => {
      const deleted = ctx.media.deleteMedia(id, expectedVersion);
      if (deleted) ctx.events.emit('media.deleted', { id });
      return { deleted };
    },
  );

  /**
   * 媒体库备份原子导入（ADR-134）：标注按名复用/新建；媒体只新建，link 已占用跳过；
   * 整个批次在单事务内提交，意外错误回滚全部（冲突是预期分支，不抛）。
   */
  registry.register<MediaImportFlowInput, MediaBackupImportResult>(
    'media.import',
    ({ backup, at }, ctx) => {
      const summary: MediaBackupImportResult = {
        total: backup.media.length,
        created: 0,
        skipped: 0,
        marksCreated: 0,
      };
      const marksByName = new Map(ctx.marks.listMarks().map((mark) => [mark.name, mark]));
      const markIdMap = new Map<string, string>();
      ctx.db.transaction(() => {
        for (const mark of backup.marks) {
          const existing = marksByName.get(mark.name);
          if (existing !== undefined) {
            markIdMap.set(mark.id, existing.id);
            continue;
          }
          const created = ctx.marks.createMark({
            name: mark.name,
            ...(mark.color === undefined ? {} : { color: mark.color }),
          });
          markIdMap.set(mark.id, created.id);
          marksByName.set(created.name, { ...created, usageCount: 0 });
          summary.marksCreated += 1;
        }
        for (const entry of backup.media) {
          const mappedMarks = entry.markIds
            .map((id) => markIdMap.get(id))
            .filter((id): id is string => id !== undefined);
          try {
            const created = ctx.media.createMedia(backupEntryToCreateInput(entry), at);
            ctx.marks.setMediaMarks(created.id, mappedMarks, at);
            summary.created += 1;
          } catch (error: unknown) {
            if (error instanceof ProviderLinkConflictError) {
              summary.skipped += 1;
              continue;
            }
            throw error;
          }
        }
      })();
      ctx.events.emit('media.imported', {
        total: summary.total,
        created: summary.created,
        skipped: summary.skipped,
        marksCreated: summary.marksCreated,
      });
      return summary;
    },
  );
}
