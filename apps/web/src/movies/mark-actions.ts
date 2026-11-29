/**
 * 标注管理的写动作（改名/删除/撤销改名）：从 MoviesView 抽出以守住单文件 ≤600 行。
 *
 * 依赖由调用方注入（api / marks 状态 / error 横幅 / 刷新函数），提示走全局 toast 队列；
 * i18n 在这里 `useI18n()`（本函数只在 setup 期调用一次）。
 */
import type { Ref } from 'vue';
import type { MarkSummary } from '@umm/contracts/api-marks';
import { describeError } from '../error-text';
import { ApiHttpError, type MoviesApi } from './api';
import { resetMarkUpdateOperation, resolveMarkUpdateOperation } from './create-operation';

export interface MarkActionDeps {
  api: MoviesApi;
  marks: Ref<MarkSummary[]>;
  error: Ref<string>;
  loadMarks: () => Promise<void>;
  loadEntries: () => Promise<void>;
  /** 标记被删除后清理筛选集合（Set 换引用触发响应）。 */
  onMarkRemoved: (id: string) => void;
  /** 翻译函数（由调用方注入，便于脱离 Vue setup 单测）。 */
  t: (key: string, named?: Record<string, unknown>) => string;
  /** 反馈出口（生产传 pushToast；注入以便脱离 UI 层单测）。 */
  /** 反馈出口（生产传 pushToast；注入以便脱离 UI 层单测）。返回 toast id 以便关闭进度条。 */
  notify: (message: string, options: MarkToastOptions) => number;
  /** 关闭指定 toast（撤销大批关联时用：先挂常驻进度条，结束/失败都清掉）。 */
  dismiss: (id: number) => void;
}

export interface MarkToastOptions {
  tone: 'info' | 'success' | 'warn' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  /** ≤0 表示不自动关闭（进度提示用 0）。 */
  duration?: number;
  /** 常驻：超同屏上限时不被后续提示顶掉（长任务进度用）。 */
  sticky?: boolean;
}

/** 撤销大关联量时的并发批次：串行 2N 次请求会让用户以为卡死。 */
const UNDO_CHUNK = 4;

/** 撤销一次标注改名：把旧名字/旧颜色写回（toast 行动按钮的回调）。 */
export function createMarkActions(deps: MarkActionDeps): {
  saveMark: (
    payload: { id: string; name: string; color: string },
    done: (ok: boolean) => void,
  ) => Promise<void>;
  removeMark: (mark: MarkSummary, done: (ok: boolean) => void) => Promise<void>;
} {
  const { t } = deps;

  /** 重做改名：把撤销前的目标值再写回（行动链的另一半）。 */
  async function redoMarkRename(id: string, name: string, color: string): Promise<void> {
    try {
      await deps.api.updateMark(id, { name, color });
      await Promise.all([deps.loadMarks(), deps.loadEntries()]);
      deps.notify(t('mv.toast.markRenamedAgain', { to: name }), { tone: 'info' });
    } catch (e: unknown) {
      deps.error.value = describeError(e, t);
      deps.notify(deps.error.value, {
        tone: 'error',
        actionLabel: t('mv.toast.retry'),
        onAction: () => {
          void redoMarkRename(id, name, color);
        },
      });
    }
  }

  async function undoMarkRename(
    id: string,
    name: string,
    color: string,
    /** 撤销前的目标值：用于「重做」再写回。 */
    forward: { name: string; color: string },
  ): Promise<void> {
    try {
      await deps.api.updateMark(id, { name, color });
      await Promise.all([deps.loadMarks(), deps.loadEntries()]);
      deps.notify(t('mv.toast.renameUndone'), {
        tone: 'info',
        actionLabel: t('mv.toast.redo'),
        onAction: () => {
          void redoMarkRename(id, forward.name, forward.color);
        },
      });
    } catch (e: unknown) {
      deps.error.value = describeError(e, t);
      deps.notify(deps.error.value, {
        tone: 'error',
        actionLabel: t('mv.toast.retry'),
        onAction: () => {
          void undoMarkRename(id, name, color, forward);
        },
      });
    }
  }

  async function saveMark(
    payload: { id: string; name: string; color: string },
    done: (ok: boolean) => void,
  ): Promise<void> {
    deps.error.value = '';
    const previous = deps.marks.value.find((mark) => mark.id === payload.id);
    try {
      const operationId = resolveMarkUpdateOperation(payload);
      await deps.api.updateMark(payload.id, {
        name: payload.name,
        color: payload.color,
        operationId,
      });
      await Promise.all([deps.loadMarks(), deps.loadEntries()]);
      if (previous && previous.name !== payload.name) {
        const prevName = previous.name;
        const prevColor = previous.color ?? '#6d28d9';
        // 改名可撤销：toast 上给「撤销」行动（带行动按钮的提示默认停留 6s）
        deps.notify(t('mv.toast.markRenamed', { to: payload.name }), {
          tone: 'success',
          actionLabel: t('mv.toast.undo'),
          onAction: () => {
            void undoMarkRename(payload.id, prevName, prevColor, {
              name: payload.name,
              color: payload.color,
            });
          },
        });
      } else {
        deps.notify(t('mv.toast.markSaved', { name: payload.name }), { tone: 'success' });
      }
      resetMarkUpdateOperation();
      done(true);
    } catch (e: unknown) {
      deps.error.value = describeError(e, t);
      done(false);
    }
  }

  /** 撤销删除：重建标注定义，并按删除前受影响媒体分批恢复关联（大关联量挂进度提示）。 */
  async function undoMarkDelete(
    name: string,
    color: string | undefined,
    affectedMediaIds: readonly string[],
    /** 重试时复用上一轮已重建的定义：避免「定义建好、关联写失败」后重试再建一个同名标注。 */
    existingMarkId?: string,
    /** 创建定义的幂等键：响应丢失时重试复用，避免重复建标。 */
    createOperationId: string = crypto.randomUUID(),
  ): Promise<void> {
    let markId = existingMarkId ?? '';
    let progressId: number | null = null;
    /** 结束/失败都必须关掉进度条（否则「正在恢复…」会永远挂着）。 */
    const clearProgress = (): void => {
      if (progressId !== null) {
        deps.dismiss(progressId);
        progressId = null;
      }
    };
    try {
      if (markId === '') {
        const created = await deps.api.createMark({
          name,
          ...(color ? { color } : {}),
          operationId: createOperationId,
        });
        markId = created.mark.id;
      }
      const targetMarkId = markId;
      if (affectedMediaIds.length > UNDO_CHUNK) {
        progressId = deps.notify(t('mv.toast.markRestoring', { count: affectedMediaIds.length }), {
          tone: 'info',
          duration: 0,
          sticky: true,
        });
      }
      for (let start = 0; start < affectedMediaIds.length; start += UNDO_CHUNK) {
        const chunk = affectedMediaIds.slice(start, start + UNDO_CHUNK);
        await Promise.all(
          chunk.map(async (mediaId) => {
            const entry = await deps.api.fetchMediaDetail(mediaId);
            // 幂等：部分失败的媒体可能已含目标标注；重复 id 会让服务端 set 冲突
            const ids = [...new Set([...entry.marks.map((mark) => mark.id), targetMarkId])];
            await deps.api.setMediaMarks(mediaId, ids);
          }),
        );
      }
      await Promise.all([deps.loadMarks(), deps.loadEntries()]);
      clearProgress();
      deps.notify(t('mv.toast.markRestored', { name }), {
        tone: 'info',
        actionLabel: t('mv.toast.redo'),
        onAction: () => {
          void redoMarkDelete(targetMarkId, name);
        },
      });
    } catch (e: unknown) {
      clearProgress();
      deps.error.value = describeError(e, t);
      // 失败可重试：重试按钮重新走同一批受影响媒体（闭包由父级持有，安全）
      deps.notify(deps.error.value, {
        tone: 'error',
        duration: 6000,
        actionLabel: t('mv.toast.retry'),
        onAction: () => {
          void undoMarkDelete(
            name,
            color,
            affectedMediaIds,
            markId === '' ? undefined : markId,
            createOperationId,
          );
        },
      });
    }
  }

  /** 重做删除：把撤销时重建的定义再删掉（行动链的另一半）。 */
  async function redoMarkDelete(markId: string, name: string): Promise<void> {
    try {
      await deps.api.deleteMark(markId);
      await Promise.all([deps.loadMarks(), deps.loadEntries()]);
      deps.notify(t('mv.toast.markRedone', { name }), { tone: 'info' });
    } catch (e: unknown) {
      // DELETE 幂等：404 表示目标已不存在（前一次可能已成功但响应丢失），按成功收口。
      if (e instanceof ApiHttpError && e.status === 404) {
        await Promise.all([deps.loadMarks(), deps.loadEntries()]);
        deps.notify(t('mv.toast.markRedone', { name }), { tone: 'info' });
        return;
      }
      deps.error.value = describeError(e, t);
      deps.notify(deps.error.value, {
        tone: 'error',
        actionLabel: t('mv.toast.retry'),
        onAction: () => {
          void redoMarkDelete(markId, name);
        },
      });
    }
  }

  async function removeMark(mark: MarkSummary, done: (ok: boolean) => void): Promise<void> {
    deps.error.value = '';
    try {
      const result = await deps.api.deleteMark(mark.id);
      deps.onMarkRemoved(mark.id);
      const prevName = mark.name;
      const prevColor = mark.color ?? undefined;
      const affected = result.affectedMediaIds;
      deps.notify(t('mv.toast.markDeleted', { name: prevName }), {
        tone: 'success',
        actionLabel: t('mv.toast.undo'),
        onAction: () => {
          void undoMarkDelete(prevName, prevColor, affected);
        },
      });
      await Promise.all([deps.loadMarks(), deps.loadEntries()]);
      done(true);
    } catch (e: unknown) {
      deps.error.value = describeError(e, t);
      done(false);
    }
  }

  return { saveMark, removeMark };
}
