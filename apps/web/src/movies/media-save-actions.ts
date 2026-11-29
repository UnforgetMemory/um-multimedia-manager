/**
 * 媒体保存的「成功反馈 + 撤销」编排：从 MoviesView 抽出（尺寸门禁 ≤600 行）。
 *
 * 为什么在父级：保存 toast 的撤销动作可能**在抽屉关闭后**才被点击——
 * 闭包必须挂在仍存活的父组件上，撤销回写后还要刷新父级列表与 hero 统计。
 *
 * 依赖注入（api / t / notify / applyUpdated）便于脱离 Vue setup 与网络单测。
 */
import type { MediaEntryResponse, MediaSnapshot } from '@umm/contracts/api-media';
import type { MoviesApi } from './api';
import { restoreMedia } from './save-undo';
import { describeError } from '../error-text';

export interface SaveToastOptions {
  tone: 'success' | 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface MediaSaveDeps {
  api: MoviesApi;
  t: (key: string, named?: Record<string, unknown>) => string;
  /** 反馈出口（生产传 pushToast；注入以便脱离 UI 层单测）。 */
  notify: (message: string, options: SaveToastOptions) => void;
  /** 把更新后的条目写回列表（父级负责，撤销成功后列表/统计同步刷新）。 */
  applyUpdated: (entry: MediaEntryResponse) => void;
}

export interface MediaSaveActions {
  onSaved: (payload: { before: MediaSnapshot; updated: MediaEntryResponse }) => void;
}

export function createMediaSaveActions(deps: MediaSaveDeps): MediaSaveActions {
  /** 重做本次保存：把「保存后快照」重新写回（expectedVersion = 撤销后的新版本）。 */
  async function redoSave(after: MediaSnapshot, currentVersion: number): Promise<void> {
    try {
      const reapplied = await restoreMedia(deps.api, after, currentVersion);
      deps.applyUpdated(reapplied);
      deps.notify(deps.t('mv.toast.saveRedone'), { tone: 'info' });
    } catch (e: unknown) {
      deps.notify(describeError(e, deps.t), {
        tone: 'error',
        actionLabel: deps.t('mv.toast.retry'),
        onAction: () => {
          void redoSave(after, currentVersion);
        },
      });
    }
  }

  /** 撤销本次保存：保存前快照 + 保存后新版本（CAS）回写；成功后提供「重做」形成对称链。 */
  async function undoSave(
    before: MediaSnapshot,
    after: MediaSnapshot,
    currentVersion: number,
  ): Promise<void> {
    try {
      const restored = await restoreMedia(deps.api, before, currentVersion);
      deps.applyUpdated(restored);
      deps.notify(deps.t('mv.toast.saveUndone'), {
        tone: 'info',
        actionLabel: deps.t('mv.toast.redo'),
        onAction: () => {
          void redoSave(after, restored.media.recordVersion);
        },
      });
    } catch (e: unknown) {
      deps.notify(describeError(e, deps.t), {
        tone: 'error',
        actionLabel: deps.t('mv.toast.retry'),
        onAction: () => {
          void undoSave(before, after, currentVersion);
        },
      });
    }
  }

  function onSaved(payload: { before: MediaSnapshot; updated: MediaEntryResponse }): void {
    deps.notify(
      deps.t('mv.toast.saved', { title: payload.updated.media.title ?? payload.updated.media.id }),
      {
        tone: 'success',
        actionLabel: deps.t('mv.toast.undo'),
        onAction: () => {
          void undoSave(payload.before, payload.updated.media, payload.updated.media.recordVersion);
        },
      },
    );
  }

  return { onSaved };
}
