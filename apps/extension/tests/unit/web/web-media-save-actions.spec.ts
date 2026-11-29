import { test, expect } from '@playwright/test';
import type { MediaEntryResponse, MediaSnapshot } from '@umm/contracts/api-media';
import type { MoviesApi } from '@umm/web/movies/api';
import { createMediaSaveActions } from '@umm/web/movies/media-save-actions';

/**
 * 保存反馈/撤销编排：闭包由父级持有（抽屉关闭后仍可撤销），
 * 这里用注入 deps 钉死「toast 带撤销 / 撤销回写用保存后版本 / 失败给错误反馈」。
 */

function snapshot(overrides: Partial<MediaSnapshot> = {}): MediaSnapshot {
  return {
    id: 'm1',
    kind: 'movie',
    title: '旧标题',
    originalTitle: null,
    year: 2014,
    summary: null,
    posterUrl: null,
    backdropUrl: null,
    genres: [],
    runtime: null,
    seasons: [],
    status: 2,
    rating: 8,
    comment: null,
    locked: false,
    lockedAt: null,
    primaryPlatform: null,
    sources: null,
    schemaVersion: 3,
    recordVersion: 2,
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function entry(media: MediaSnapshot): MediaEntryResponse {
  return { media, links: [], marks: [] };
}

function makeDeps() {
  const notices: Array<{
    message: string;
    options: { tone: string; actionLabel?: string; onAction?: () => void };
  }> = [];
  const updates: Array<{ id: string; payload: Record<string, unknown> }> = [];
  const applied: MediaEntryResponse[] = [];
  const dep = {
    api: {
      async updateMedia(id: string, payload: Record<string, unknown>) {
        updates.push({ id, payload });
        return entry(snapshot({ id, title: String(payload.title ?? ''), recordVersion: 3 }));
      },
    } as unknown as MoviesApi,
    t: (key: string, named?: Record<string, unknown>) =>
      named ? `${key}|${JSON.stringify(named)}` : key,
    notify: (
      message: string,
      options: { tone: string; actionLabel?: string; onAction?: () => void },
    ) => {
      notices.push({ message, options });
    },
    applyUpdated: (value: MediaEntryResponse) => {
      applied.push(value);
    },
  };
  return { dep, notices, updates, applied };
}

test.describe('media-save-actions（保存反馈/撤销）', () => {
  test('保存成功 toast 带「撤销」，点击后按保存后版本回写并刷新列表', async () => {
    const { dep, notices, updates, applied } = makeDeps();
    const { onSaved } = createMediaSaveActions(dep);
    const before = snapshot({ recordVersion: 1, title: '旧标题' });
    const updated = entry(snapshot({ recordVersion: 2, title: '新标题' }));
    onSaved({ before, updated });

    const notice = notices[0];
    expect(notice?.options.tone).toBe('success');
    expect(notice?.options.actionLabel).toContain('mv.toast.undo');
    const onAction = notice?.options.onAction;
    expect(typeof onAction).toBe('function');
    onAction?.();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(updates).toHaveLength(1);
    expect(updates[0]?.id).toBe('m1');
    expect(updates[0]?.payload.expectedVersion).toBe(2); // 保存后的新版本
    expect(updates[0]?.payload.title).toBe('旧标题');
    expect(applied).toHaveLength(1);
    expect(notices.some((item) => item.message.includes('mv.toast.saveUndone'))).toBe(true);
  });

  test('撤销失败：错误反馈（error toast），不回写列表', async () => {
    const { dep, notices, applied } = makeDeps();
    const failing = {
      ...dep,
      api: {
        updateMedia: async () => {
          throw new Error('offline');
        },
      } as unknown as MoviesApi,
    };
    const { onSaved } = createMediaSaveActions(failing);
    onSaved({
      before: snapshot({ recordVersion: 1 }),
      updated: entry(snapshot({ recordVersion: 2 })),
    });
    notices[0]?.options.onAction?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const errorNotice = notices.find((item) => item.options.tone === 'error');
    expect(errorNotice?.message).toContain('offline');
    expect(applied).toHaveLength(0);
  });

  test('撤销失败带重试：retry 行动重放同一回写并成功刷新列表', async () => {
    const { dep, notices, updates, applied } = makeDeps();
    let attempt = 0;
    const flaky = {
      ...dep,
      api: {
        async updateMedia(id: string, payload: Record<string, unknown>) {
          attempt += 1;
          if (attempt === 1) throw new Error('offline');
          updates.push({ id, payload });
          return entry(snapshot({ id, title: String(payload.title ?? ''), recordVersion: 3 }));
        },
      } as unknown as MoviesApi,
    };
    const { onSaved } = createMediaSaveActions(flaky);
    onSaved({
      before: snapshot({ recordVersion: 1 }),
      updated: entry(snapshot({ recordVersion: 2 })),
    });
    notices[0]?.options.onAction?.(); // 第一次撤销失败
    await new Promise((resolve) => setTimeout(resolve, 20));
    const errorNotice = notices.find((notice) => notice.options.tone === 'error');
    expect(errorNotice?.message).toContain('offline');
    expect(errorNotice?.options.actionLabel, '错误 toast 带重试').toContain('mv.toast.retry');

    errorNotice?.options.onAction?.(); // 重试成功
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updates).toHaveLength(1);
    expect(applied).toHaveLength(1);
    expect(notices.some((notice) => notice.message.includes('mv.toast.saveUndone'))).toBe(true);
    expect(attempt).toBe(2);
  });

  test('撤销成功后 toast 带「重做」：重做把编辑值按撤销后版本再写回', async () => {
    const { dep, notices, updates, applied } = makeDeps();
    const { onSaved } = createMediaSaveActions(dep);
    const before = snapshot({ recordVersion: 1, title: '旧标题' });
    const updated = entry(snapshot({ recordVersion: 2, title: '新标题', rating: 9 }));
    onSaved({ before, updated });

    // 第一次写回 = 撤销（保存后版本 2）
    notices[0]?.options.onAction?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updates[0]?.payload.title).toBe('旧标题');
    const undoneNotice = notices.find((notice) => notice.message.includes('mv.toast.saveUndone'));
    expect(undoneNotice?.options.actionLabel, '撤销 toast 带重做').toContain('mv.toast.redo');

    // 重做：expectedVersion 取撤销后的新版本（fake 返回 3），载荷回到编辑值
    undoneNotice?.options.onAction?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updates).toHaveLength(2);
    expect(updates[1]?.payload.expectedVersion).toBe(3);
    expect(updates[1]?.payload.title).toBe('新标题');
    expect(updates[1]?.payload.rating).toBe(9);
    expect(applied).toHaveLength(2);
    expect(notices.some((notice) => notice.message.includes('mv.toast.saveRedone'))).toBe(true);
  });
});
