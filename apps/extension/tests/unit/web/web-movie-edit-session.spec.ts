/**
 * 电影详情抽屉的编辑会话状态机（`apps/web/src/movies/use-movie-edit-session.ts`，ADR-058）。
 *
 * 只测状态机 + 依赖注入（不碰 DOM/网络）：
 * - **脏数据闸门**：编辑态有未保存修改时，关闭/取消都必须先问，不得静默丢弃（历史 bug）；
 * - **域校验**：year/runtime 越界时 `requestSave()` 返回具名结果且不弹二次确认；
 * - **CAS 保存**：`expectedVersion` 取读侧版本、电视才带 seasons、成功后退出编辑态并回报。
 *
 * 焦点策略（进入编辑聚焦标题、退出还原「编辑」按钮）留在组件里，由 e2e 覆盖。
 */
import { test, expect } from '@playwright/test';
import { effectScope, nextTick, ref } from 'vue';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { MediaConflictError, type MoviesApi } from '@umm/web/movies/api';
import { useMovieEditSession } from '@umm/web/movies/use-movie-edit-session';
import { defineGlobal, initFileSandbox } from '../helpers/global-sandbox';

/**
 * 脏状态会挂 `beforeunload`（`useUnsavedGuard` → `attachBeforeUnload(globalThis.window)`）。
 * worker 复用会让**别的 spec 留下的 window 桩**残留，所以这里自己装一个最小 Window：
 * 行为不依赖运行顺序，且 `isolation:check` 通过 `defineGlobal` 登记还原。
 */
initFileSandbox();
const listeners = new Map<string, Set<(event: BeforeUnloadEvent) => void>>();
defineGlobal('window', {
  addEventListener: (type: string, listener: (event: BeforeUnloadEvent) => void) => {
    const set = listeners.get(type) ?? new Set();
    set.add(listener);
    listeners.set(type, set);
  },
  removeEventListener: (type: string, listener: (event: BeforeUnloadEvent) => void) => {
    listeners.get(type)?.delete(listener);
  },
});

function entryOf(overrides: Partial<MediaEntryResponse['media']> = {}): MediaEntryResponse {
  return {
    media: {
      id: 'm1',
      kind: 'movie',
      recordVersion: 7,
      title: 'Dune',
      originalTitle: null,
      year: 2021,
      runtime: 155,
      genres: ['Sci-Fi'],
      seasons: [],
      summary: null,
      posterUrl: null,
      backdropUrl: null,
      comment: null,
      status: 2,
      rating: 9,
      locked: false,
      ...overrides,
    },
    links: [],
    marks: [],
  } as unknown as MediaEntryResponse;
}

interface Harness {
  scope: ReturnType<typeof effectScope>;
  session: ReturnType<typeof useMovieEditSession>;
  error: ReturnType<typeof ref<string>>;
  calls: { from: string }[];
  updates: { expectedVersion?: number; seasons?: unknown }[];
  saved: { before: number; updated: number }[];
}

function harness(
  update: (id: string, body: Record<string, unknown>) => Promise<MediaEntryResponse>,
  entry = entryOf(),
): Harness {
  const scope = effectScope();
  const error = ref('');
  const calls: { from: string }[] = [];
  const updates: { expectedVersion?: number; seasons?: unknown }[] = [];
  const saved: { before: number; updated: number }[] = [];
  const api = {
    updateMedia: (id: string, body: Record<string, unknown>) => {
      updates.push({ expectedVersion: body.expectedVersion as number, seasons: body.seasons });
      return update(id, body);
    },
  } as unknown as MoviesApi;
  const session = scope.run(() =>
    useMovieEditSession({
      api,
      getEntry: () => entry,
      error,
      t: (key, named) => (named ? `${key}:${Object.values(named).join(',')}` : key),
      describe: (e) => (e instanceof Error ? e.message : String(e)),
      pushToast: (message, tone) => calls.push({ from: `${tone}:${message}` }),
      onEnterEdit: () => calls.push({ from: 'enter' }),
      onExitEdit: () => calls.push({ from: 'exit' }),
      onClose: () => calls.push({ from: 'close' }),
      onUpdated: () => calls.push({ from: 'updated' }),
      onSaved: ({ before, updated }) =>
        saved.push({ before: before.recordVersion, updated: updated.media.recordVersion }),
    }),
  ) as ReturnType<typeof useMovieEditSession>;
  return { scope, session, error, calls, updates, saved };
}

test.describe('编辑会话状态机', () => {
  test('进入编辑：表单从条目装载，脏标记在改动后为真', async () => {
    const h = harness(async () => entryOf());
    h.session.startEdit();
    expect(h.session.mode.value).toBe('edit');
    expect(h.session.form.title).toBe('Dune');
    expect(h.session.form.year).toBe('2021');
    expect(h.session.form.genres).toBe('Sci-Fi');
    expect(h.session.isDirty.value).toBe(false);
    h.session.form.title = 'Dune: Part Two';
    await nextTick();
    expect(h.session.isDirty.value).toBe(true);
    h.scope.stop();
  });

  test('脏数据时关闭/取消都要先确认（不得静默丢弃）', async () => {
    const h = harness(async () => entryOf());
    h.session.startEdit();
    h.session.form.title = 'changed';
    await nextTick();

    expect(h.session.requestClose(), '有脏数据时不放行关闭').toBe(false);
    expect(h.session.pendingDiscard.value).toBe('close');

    h.session.discardChanges();
    expect(
      h.calls.some((c) => c.from === 'close'),
      '确认后真正关闭抽屉',
    ).toBe(true);

    // 取消路径
    const h2 = harness(async () => entryOf());
    h2.session.startEdit();
    h2.session.form.title = 'changed2';
    await nextTick();
    h2.session.requestCancelEdit();
    expect(h2.session.pendingDiscard.value).toBe('cancel');
    h2.session.discardChanges();
    expect(h2.session.mode.value).toBe('view');
    expect(h2.session.form.title, '丢弃后表单回到条目值').toBe('Dune');
    h.scope.stop();
    h2.scope.stop();
  });

  test('无脏数据时关闭直接放行', async () => {
    const h = harness(async () => entryOf());
    h.session.startEdit();
    expect(h.session.requestClose()).toBe(true);
    h.scope.stop();
  });

  test('域校验失败：返回具名结果且不弹二次确认', async () => {
    const h = harness(async () => entryOf());
    h.session.startEdit();
    h.session.form.year = '1200';
    expect(h.session.requestSave()).toBe('invalid-year');
    expect(h.session.confirmSave.value).toBe(false);
    expect(h.session.yearError.value).not.toBe('');
    expect(h.session.runtimeError.value).toBe('');

    h.session.form.year = '2021';
    h.session.form.runtime = '99999';
    expect(h.session.requestSave()).toBe('invalid-runtime');

    h.session.form.runtime = '155';
    expect(h.session.requestSave()).toBe('confirm');
    expect(h.session.confirmSave.value).toBe(true);
    h.scope.stop();
  });

  test('保存成功：expectedVersion 取读侧版本，退出编辑态并回报 before/updated', async () => {
    const updated = entryOf({ recordVersion: 8, title: 'Dune (new)' });
    const h = harness(async () => updated);
    h.session.startEdit();
    h.session.form.title = 'Dune (new)';
    await h.session.performSave();

    expect(h.updates[0]?.expectedVersion).toBe(7);
    expect(h.session.mode.value).toBe('view');
    expect(h.session.saving.value).toBe(false);
    expect(h.saved).toEqual([{ before: 7, updated: 8 }]);
    h.scope.stop();
  });

  /**
   * 回归：组合式函数必须**每次**从 `getEntry()` 读当前条目，而不是在创建时按值捕获。
   *
   * 2026-12-01 实测：剧集「编辑同步」e2e 在保存后被 409 打回编辑态——前面几次
   * 「季/集标记」已把服务端版本推进到 4，而按值捕获的条目仍是 3。改成按值入参时
   * 单测全绿但 e2e 红，因为单测里的条目从不变化。
   */
  test('父级在会话期间推进版本：expectedVersion 用最新条目（不按值捕获）', async () => {
    const scope = effectScope();
    const error = ref('');
    const current = ref(entryOf({ recordVersion: 3 }));
    const updates: { expectedVersion?: number }[] = [];
    const api = {
      updateMedia: (_id: string, body: Record<string, unknown>) => {
        updates.push({ expectedVersion: body.expectedVersion as number });
        return Promise.resolve(entryOf({ recordVersion: 5 }));
      },
    } as unknown as MoviesApi;
    const session = scope.run(() =>
      useMovieEditSession({
        api,
        getEntry: () => current.value,
        error,
        t: (key) => key,
        describe: (e) => (e instanceof Error ? e.message : String(e)),
        pushToast: () => {},
        onEnterEdit: () => {},
        onExitEdit: () => {},
        onClose: () => {},
        onUpdated: () => {},
        onSaved: () => {},
      }),
    ) as ReturnType<typeof useMovieEditSession>;

    session.startEdit();
    // 编辑期间外部（季/集标记保存）推进了服务端版本
    current.value = entryOf({ recordVersion: 4, title: 'Dune' });
    await nextTick();
    await session.performSave();
    expect(updates[0]?.expectedVersion, '必须提交最新版本，否则服务端 409').toBe(4);
    scope.stop();
  });

  test('电视条目才带 seasons；电影条目不带', async () => {
    const tv = entryOf({
      kind: 'tv',
      seasons: [{ seasonNumber: 1, episodes: [], posterUrl: null, summary: null }] as never,
    });
    const h = harness(async () => tv, tv);
    h.session.startEdit();
    await h.session.performSave();
    expect(Array.isArray(h.updates[0]?.seasons)).toBe(true);
    h.scope.stop();

    const movie = entryOf();
    const h2 = harness(async () => movie, movie);
    h2.session.startEdit();
    await h2.session.performSave();
    expect(h2.updates[0]?.seasons).toBeUndefined();
    h2.scope.stop();
  });

  test('CAS 冲突：呈现 conflict 且不退出编辑态', async () => {
    const current = entryOf({ recordVersion: 9 });
    const h = harness(async () => {
      throw new MediaConflictError(current);
    });
    h.session.startEdit();
    await h.session.performSave();
    expect(h.session.conflict.value?.media.recordVersion).toBe(9);
    expect(h.session.mode.value, '冲突时保持编辑态，等用户决定').toBe('edit');
    expect(h.error.value).toBe('');
    h.scope.stop();
  });

  test('「加载最新」：把服务端现值交给父级、退出编辑态并提示', async () => {
    const current = entryOf({ recordVersion: 9 });
    const h = harness(async () => current);
    h.session.startEdit();
    h.session.conflict.value = current;
    h.session.loadConflictCurrent();
    expect(h.calls.some((c) => c.from === 'updated')).toBe(true);
    expect(h.calls.some((c) => c.from === 'info:mv.toast.reloaded')).toBe(true);
    expect(h.session.mode.value).toBe('view');
    expect(h.session.conflict.value).toBeNull();
    h.scope.stop();
  });

  test('保存失败（非冲突）：错误横幅 + 失败 toast，编辑态保留', async () => {
    const h = harness(async () => {
      throw new Error('boom');
    });
    h.session.startEdit();
    await h.session.performSave();
    expect(h.error.value).toBe('boom');
    expect(h.calls.some((c) => c.from.startsWith('error:mv.toast.saveFailed'))).toBe(true);
    expect(h.session.mode.value).toBe('edit');
    h.scope.stop();
  });
});
