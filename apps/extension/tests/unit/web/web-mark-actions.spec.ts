import { test, expect } from '@playwright/test';
import { ref } from 'vue';
import type { MarkSummary } from '@umm/contracts/api-marks';
import { ApiHttpError, type MoviesApi } from '@umm/web/movies/api';
import { createMarkActions } from '@umm/web/movies/mark-actions';

/**
 * 标注写动作（改名/删除/撤销）的纯逻辑单测：
 * mark-actions 用注入的 t / api / 刷新函数，可脱离 Vue setup 与网络直接验证
 * 「失败保留状态、成功刷新并回调、删除后清筛选」这些此前只有 e2e 覆盖的约定。
 */

function makeDeps() {
  const marks = ref<MarkSummary[]>([
    {
      id: 'm1',
      name: '诺兰导演',
      color: '#6d28d9',
      usageCount: 2,
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'm2',
      name: '高分经典',
      color: '#b45309',
      usageCount: 1,
      createdAt: '2026-10-02T00:00:00.000Z',
    },
  ]);
  const error = ref('');
  const calls: string[] = [];
  const api = {
    async updateMark(id: string, payload: { name: string; color: string }) {
      calls.push(`update:${id}:${payload.name}:${payload.color}`);
      return { mark: { id, name: payload.name, color: payload.color } };
    },
    async deleteMark(id: string) {
      calls.push(`delete:${id}`);
      return { deleted: true, affectedMediaIds: ['media-1'] };
    },
    async createMark(payload: { name: string; color?: string | null }) {
      calls.push(`createMark:${payload.name}:${payload.color ?? ''}`);
      return { mark: { id: 'mark-new', name: payload.name, color: payload.color ?? undefined } };
    },
    async fetchMediaDetail(id: string) {
      calls.push(`fetchMediaDetail:${id}`);
      return {
        media: { id },
        links: [],
        marks: [{ id: 'm2', name: '高分经典', createdAt: '2026-10-02T00:00:00.000Z' }],
      };
    },
    async setMediaMarks(id: string, markIds: readonly string[]) {
      calls.push(`setMediaMarks:${id}:${markIds.join(',')}`);
      return { marks: [] };
    },
  } as unknown as MoviesApi;
  const removed: string[] = [];
  const notices: Array<{
    id: number;
    message: string;
    options: {
      tone: string;
      actionLabel?: string;
      duration?: number;
      sticky?: boolean;
      onAction?: () => void;
    };
  }> = [];
  const dismissed: number[] = [];
  let nextToastId = 1;
  const dep = {
    api,
    marks,
    error,
    loadMarks: async () => {
      calls.push('loadMarks');
    },
    loadEntries: async () => {
      calls.push('loadEntries');
    },
    onMarkRemoved: (id: string) => {
      removed.push(id);
    },
    notify: (
      message: string,
      options: { tone: string; actionLabel?: string; duration?: number; onAction?: () => void },
    ) => {
      const id = nextToastId++;
      notices.push({ id, message, options });
      return id;
    },
    dismiss: (id: number) => {
      dismissed.push(id);
    },
    t: (key: string, named?: Record<string, unknown>) =>
      named ? `${key}|${JSON.stringify(named)}` : key,
  };
  return { dep, calls, removed, notices, dismissed, marks, error };
}

test.describe('mark-actions（标注写动作）', () => {
  test('大关联量删除撤销：分批并发恢复关联 + 进度条挂起后关闭', async () => {
    const { dep, calls, notices, dismissed } = makeDeps();
    const affected = Array.from({ length: 7 }, (_, index) => `media-${index + 1}`);
    const bigApi = {
      ...dep.api,
      deleteMark: async () => ({ deleted: true, affectedMediaIds: affected }),
      createMark: async (payload: { name: string }) => {
        calls.push(`createMark:${payload.name}`);
        return { mark: { id: 'mark-new', name: payload.name } };
      },
      fetchMediaDetail: async (id: string) => {
        calls.push(`fetch:${id}`);
        return { media: { id }, links: [], marks: [] };
      },
      setMediaMarks: async (id: string) => {
        calls.push(`set:${id}`);
        return { marks: [] };
      },
    } as unknown as MoviesApi;
    const { removeMark } = createMarkActions({ ...dep, api: bigApi });
    await removeMark(dep.marks.value[0]!, () => {});
    const onAction = notices[0]?.options.onAction;
    expect(typeof onAction).toBe('function');
    calls.length = 0;
    onAction?.();
    await new Promise((resolve) => setTimeout(resolve, 60));

    // 进度条：>4 个媒体时挂常驻提示，完成后关闭
    const progressNotice = notices.find((notice) =>
      notice.message.includes('mv.toast.markRestoring'),
    );
    expect(progressNotice, '大关联量有进度提示').toBeTruthy();
    expect(progressNotice?.options.duration).toBe(0);
    expect(progressNotice?.options.sticky, '进度提示常驻不被顶掉').toBe(true);
    expect(dismissed).toEqual([progressNotice!.id]);

    // 7 个媒体全部恢复（分批并发不丢目标）
    expect(calls.filter((call) => call.startsWith('fetch:')).sort()).toEqual(
      affected.map((id) => `fetch:${id}`).sort(),
    );
    expect(calls.filter((call) => call.startsWith('set:')).length).toBe(affected.length);
    expect(notices.some((notice) => notice.message.includes('mv.toast.markRestored'))).toBe(true);
  });

  test('改名成功：调 updateMark → 刷新两处 → done(true)，toast 带撤销行动', async () => {
    const { dep, calls, notices } = makeDeps();
    const { saveMark } = createMarkActions(dep);
    let ok: boolean | null = null;
    await saveMark({ id: 'm1', name: '诺兰系', color: '#6d28d9' }, (value) => {
      ok = value;
    });
    expect(calls).toEqual(['update:m1:诺兰系:#6d28d9', 'loadMarks', 'loadEntries']);
    expect(ok).toBe(true);
    const notice = notices[0];
    expect(notice?.options.tone).toBe('success');
    expect(notice?.options.actionLabel).toContain('mv.toast.undo');
    const onAction = (notice?.options as { onAction?: () => void } | undefined)?.onAction;
    expect(typeof onAction).toBe('function');
  });

  test('改名失败：错误横幅写入、输入状态保留、done(false)', async () => {
    const { dep, error } = makeDeps();
    const failing = {
      ...dep,
      api: {
        updateMark: async () => {
          throw new Error('boom');
        },
      } as unknown as MoviesApi,
    };
    const { saveMark } = createMarkActions(failing);
    let ok: boolean | null = null;
    await saveMark({ id: 'm1', name: '诺兰系', color: '#6d28d9' }, (value) => {
      ok = value;
    });
    expect(ok).toBe(false);
    expect(error.value).toContain('boom');
  });

  test('删除成功：清筛选 + 刷新 + done(true) + toast', async () => {
    const { dep, calls, removed, marks, notices } = makeDeps();
    const { removeMark } = createMarkActions(dep);
    let ok: boolean | null = null;
    await removeMark(marks.value[0]!, (value) => {
      ok = value;
    });
    expect(removed).toEqual(['m1']);
    expect(calls).toEqual(['delete:m1', 'loadMarks', 'loadEntries']);
    expect(ok).toBe(true);
    expect(notices[0]?.message).toContain('mv.toast.markDeleted');
    expect(notices[0]?.options.actionLabel).toContain('mv.toast.undo');
  });

  test('删除失败：错误横幅写入、done(false)、不清筛选', async () => {
    const { dep, error, removed } = makeDeps();
    const failing = {
      ...dep,
      api: {
        deleteMark: async () => {
          throw new Error('offline');
        },
      } as unknown as MoviesApi,
    };
    const { removeMark } = createMarkActions(failing);
    let ok: boolean | null = null;
    await removeMark(dep.marks.value[1]!, (value) => {
      ok = value;
    });
    expect(ok).toBe(false);
    expect(error.value).toContain('offline');
    expect(removed).toEqual([]);
  });

  test('撤销删除：重建定义并按受影响媒体恢复关联', async () => {
    const { dep, calls, notices, marks } = makeDeps();
    const { removeMark } = createMarkActions(dep);
    await removeMark(marks.value[0]!, () => {});
    const onAction = (notices[0]?.options as { onAction?: () => void } | undefined)?.onAction;
    expect(typeof onAction).toBe('function');
    calls.length = 0;
    onAction?.();
    // onAction 是同步包装（内部 void async）——等一拍让异步链跑完
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toEqual([
      'createMark:诺兰导演:#6d28d9',
      'fetchMediaDetail:media-1',
      'setMediaMarks:media-1:m2,mark-new',
      'loadMarks',
      'loadEntries',
    ]);
    expect(notices[1]?.message).toContain('mv.toast.markRestored');
  });

  test('撤销失败带重试：错误 toast 的 retry 行动重放同一批恢复并成功', async () => {
    const { dep, notices, dismissed } = makeDeps();
    let createAttempt = 0;
    const flaky = {
      ...dep,
      api: {
        ...dep.api,
        deleteMark: async () => ({ deleted: true, affectedMediaIds: ['media-1'] }),
        createMark: async (payload: { name: string }) => {
          createAttempt += 1;
          if (createAttempt === 1) throw new Error('offline');
          return { mark: { id: 'mark-new', name: payload.name } };
        },
        fetchMediaDetail: async (id: string) => ({ media: { id }, links: [], marks: [] }),
        setMediaMarks: async () => ({ marks: [] }),
      } as unknown as MoviesApi,
    };
    const { removeMark } = createMarkActions(flaky);
    await removeMark(dep.marks.value[0]!, () => {});
    notices[0]?.options.onAction?.(); // 第一次撤销失败
    await new Promise((resolve) => setTimeout(resolve, 20));
    const errorNotice = notices.find((notice) => notice.options.tone === 'error');
    expect(errorNotice?.message).toContain('offline');
    expect(errorNotice?.options.actionLabel, '错误 toast 带重试').toContain('mv.toast.retry');
    expect(dismissed).toEqual([]); // 小关联量无进度条

    errorNotice?.options.onAction?.(); // 重试成功
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(notices.some((notice) => notice.message.includes('mv.toast.markRestored'))).toBe(true);
    expect(createAttempt).toBe(2);
  });

  test('撤销在回写阶段失败：重试复用已重建的定义，不重复创建同名标注', async () => {
    const { dep, notices } = makeDeps();
    let createMarkCalls = 0;
    let setMarksCalls = 0;
    const flaky = {
      ...dep,
      api: {
        ...dep.api,
        deleteMark: async () => ({ deleted: true, affectedMediaIds: ['media-1'] }),
        createMark: async (payload: { name: string }) => {
          createMarkCalls += 1;
          return { mark: { id: 'mark-once', name: payload.name } };
        },
        fetchMediaDetail: async (id: string) => ({ media: { id }, links: [], marks: [] }),
        setMediaMarks: async () => {
          setMarksCalls += 1;
          if (setMarksCalls === 1) throw new Error('write failed');
          return { marks: [] };
        },
      } as unknown as MoviesApi,
    };
    const { removeMark } = createMarkActions(flaky);
    await removeMark(dep.marks.value[0]!, () => {});
    notices[0]?.options.onAction?.(); // 第一次撤销：定义成功、关联回写失败
    await new Promise((resolve) => setTimeout(resolve, 20));
    const errorNotice = notices.find((notice) => notice.options.tone === 'error');
    expect(errorNotice?.options.actionLabel).toContain('mv.toast.retry');
    expect(createMarkCalls).toBe(1);
    expect(setMarksCalls).toBe(1);

    errorNotice?.options.onAction?.(); // 重试：复用 mark-once，只补回写
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(createMarkCalls, '重试不得重复创建定义').toBe(1);
    expect(setMarksCalls).toBe(2);
    expect(notices.some((notice) => notice.message.includes('mv.toast.markRestored'))).toBe(true);
  });

  test('撤销删除成功后 toast 带「重做」：重做把重建的标注再删除', async () => {
    const { dep, calls, notices } = makeDeps();
    const deleted: string[] = [];
    const api = {
      ...dep.api,
      deleteMark: async (id: string) => {
        deleted.push(id);
        return { deleted: true, affectedMediaIds: [] };
      },
      createMark: async (payload: { name: string }) => {
        calls.push(`createMark:${payload.name}`);
        return { mark: { id: 'mark-rebuilt', name: payload.name } };
      },
      fetchMediaDetail: async (id: string) => ({ media: { id }, links: [], marks: [] }),
      setMediaMarks: async () => ({ marks: [] }),
    } as unknown as MoviesApi;
    const { removeMark } = createMarkActions({ ...dep, api });
    await removeMark(dep.marks.value[0]!, () => {});
    notices[0]?.options.onAction?.(); // 撤销删除：重建 + 恢复
    await new Promise((resolve) => setTimeout(resolve, 20));
    const restoredNotice = notices.find((notice) =>
      notice.message.includes('mv.toast.markRestored'),
    );
    expect(restoredNotice?.options.actionLabel, '恢复 toast 带重做').toContain('mv.toast.redo');

    deleted.length = 0; // 只统计重做阶段的删除
    restoredNotice?.options.onAction?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(deleted, '重做删除的是重建的标注').toEqual(['mark-rebuilt']);
    expect(notices.some((notice) => notice.message.includes('mv.toast.markRedone'))).toBe(true);
  });

  test('改名撤销成功后 toast 带「重做」：重做把目标名再写回', async () => {
    const { dep, notices, calls } = makeDeps();
    const updates: Array<{ id: string; payload: Record<string, unknown> }> = [];
    const api = {
      ...dep.api,
      updateMark: async (id: string, payload: Record<string, unknown>) => {
        updates.push({ id, payload });
        return { mark: { id, name: String(payload.name) } };
      },
    } as unknown as MoviesApi;
    const { saveMark } = createMarkActions({ ...dep, api });
    await saveMark({ id: 'm1', name: '诺兰系', color: '#6d28d9' }, () => {});
    updates.length = 0; // 只统计撤销/重做阶段
    notices[0]?.options.onAction?.(); // 撤销改名
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updates[0]?.payload.name).toBe('诺兰导演');
    const undone = notices.find((notice) => notice.message.includes('mv.toast.renameUndone'));
    expect(undone?.options.actionLabel, '撤销 toast 带重做').toContain('mv.toast.redo');

    void calls;
    undone?.options.onAction?.(); // 重做改名
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(updates[1]?.payload.name).toBe('诺兰系');
    expect(updates[1]?.payload.color).toBe('#6d28d9');
    expect(notices.some((notice) => notice.message.includes('mv.toast.markRenamedAgain'))).toBe(
      true,
    );
  });

  test('删除撤销创建失败重试：复用同一 operationId，避免重复建标', async () => {
    const { dep, notices } = makeDeps();
    const affected = ['media-1'];
    const ids: string[] = [];
    let attempts = 0;
    const api = {
      ...dep.api,
      deleteMark: async () => ({ deleted: true, affectedMediaIds: affected }),
      createMark: async (payload: { name: string; operationId?: string }) => {
        ids.push(payload.operationId ?? '');
        attempts += 1;
        if (attempts === 1) throw new Error('network');
        return { mark: { id: 'mark-restored', name: payload.name } };
      },
      fetchMediaDetail: async (id: string) => ({ media: { id }, links: [], marks: [] }),
      setMediaMarks: async () => ({ marks: [] }),
    } as unknown as MoviesApi;
    const { removeMark } = createMarkActions({ ...dep, api });
    await removeMark(dep.marks.value[0]!, () => {});
    const undo = notices.find((notice) => notice.message.includes('mv.toast.markDeleted'))?.options
      .onAction;
    expect(typeof undo).toBe('function');
    undo?.();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const retry = notices.find((notice) => notice.options.actionLabel === 'mv.toast.retry')?.options
      .onAction;
    expect(typeof retry, '失败 toast 带重试').toBe('function');
    retry?.();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1], '重试复用 operationId').toBe(ids[0]);
  });

  test('重做删除遇 404：按幂等成功处理，不报错', async () => {
    const { dep, calls, notices, error } = makeDeps();
    const affectedMediaIds = ['media-1'];
    const api = {
      ...dep.api,
      deleteMark: async () => ({ deleted: true, affectedMediaIds }),
      createMark: async (payload: { name: string }) => ({
        mark: { id: 'mark-restored', name: payload.name },
      }),
      fetchMediaDetail: async (id: string) => ({ media: { id }, links: [], marks: [] }),
      setMediaMarks: async () => ({ marks: [] }),
    } as unknown as MoviesApi;
    const { removeMark } = createMarkActions({ ...dep, api });
    await removeMark(dep.marks.value[0]!, () => {});
    const undo = notices.find((notice) => notice.message.includes('mv.toast.markDeleted'))?.options
      .onAction;
    undo?.();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const redo = notices.find((notice) => notice.message.includes('mv.toast.markRestored'))?.options
      .onAction;
    expect(typeof redo).toBe('function');

    // 模拟「首次 DELETE 已成功但响应丢失」：再次 DELETE 返回 404
    (api as { deleteMark: MoviesApi['deleteMark'] }).deleteMark = async () => {
      throw new ApiHttpError(404, ': mark not found');
    };
    calls.length = 0;
    error.value = '';
    redo?.();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(error.value).toBe('');
    expect(
      notices.some((notice) => notice.message.includes('mv.toast.markRedone')),
      '404 不弹错误，按成功提示',
    ).toBe(true);
    expect(calls).toContain('loadMarks');
    expect(calls).toContain('loadEntries');
  });

  test('改名失败重试复用 operationId，成功后重置', async () => {
    const { dep, error } = makeDeps();
    const operationIds: string[] = [];
    let attempts = 0;
    const api = {
      ...dep.api,
      updateMark: async (_id: string, payload: { name: string; operationId?: string }) => {
        operationIds.push(payload.operationId ?? '');
        attempts += 1;
        if (attempts === 1) throw new Error('network');
        return { mark: { id: 'mark-1', name: payload.name, createdAt: 'x' } };
      },
    } as unknown as MoviesApi;
    const { saveMark } = createMarkActions({ ...dep, api });
    let ok: boolean | null = null;
    const done = (value: boolean) => {
      ok = value;
    };
    await saveMark({ id: 'mark-1', name: '新名', color: '#3b82f6' }, done);
    expect(ok).toBe(false);
    expect(error.value).not.toBe('');

    await saveMark({ id: 'mark-1', name: '新名', color: '#3b82f6' }, done);
    expect(ok).toBe(true);
    expect(operationIds).toHaveLength(2);
    expect(operationIds[1], '重试复用 operationId').toBe(operationIds[0]);
    expect(operationIds[0]).toBeTruthy();

    // 成功后重置：同一表单再改一次应换新 opId
    await saveMark({ id: 'mark-1', name: '新名', color: '#3b82f6' }, done);
    expect(operationIds[2]).not.toBe(operationIds[0]);
  });
});
