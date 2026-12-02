/**
 * 电影详情抽屉的「编辑会话」状态机（ADR-058）。
 *
 * 从 `MovieDetail.vue`（≈599 行，贴着 600 行门禁）抽出：查看/编辑切换、脏标记闸门、域校验、
 * 二次确认、CAS 保存与 409 冲突恢复 —— 约 175 行内聚逻辑，且是抽屉里**唯一**写过竞态/化档 bug 的区域：
 *
 * - 关闭闸门：编辑态有未保存修改时不得静默消失（历史 bug：Escape 直接丢编辑）；
 * - 域校验：`type=number` 允许越界/小数，旧实现会静默取整或吞成 null，用户以为保存成功；
 * - CAS：`expectedVersion` 取自读侧版本，冲突时以 `conflict` 呈现并允许「加载最新」。
 *
 * 焦点管理（`focusEditButton` / `focusFirstField` / `onModeSettled`）留在组件里：它依赖 DOM id 与
 * 视图过渡，抽进来只会把 DOM 细节渗到状态机。组件通过 `onEnterEdit` / `onExitEdit` 回调接管。
 */
import { computed, reactive, ref, type ComputedRef, type Ref } from 'vue';
import type {
  MediaEntryResponse,
  MediaSeason,
  MediaSnapshot,
  MediaUpdateRequest,
} from '@umm/contracts/api-media';
import { MediaConflictError, type MoviesApi } from './api';
import { numOrNull, runtimeValidity, yearValidity } from './media-number-fields';
import { useUnsavedGuard } from './use-unsaved-guard';

/** 编辑表单的原始形状（数字/季集用字符串或数组承载，提交时再归一）。 */
export interface MovieEditForm {
  title: string;
  originalTitle: string;
  year: string;
  runtime: string;
  genres: string;
  seasons: MediaSeason[];
  summary: string;
  posterUrl: string;
  backdropUrl: string;
  comment: string;
  status: number;
  rating: number;
  locked: boolean;
}

export type MovieEditMode = 'view' | 'edit';
/** 待确认的丢弃动作：close=关抽屉，cancel=退出编辑。 */
export type PendingDiscard = 'close' | 'cancel' | null;
/** `requestSave()` 的具名结果：只有 `'confirm'` 才是真的弹出了二次确认。 */
export type SaveRequestResult = 'confirm' | 'saving' | 'invalid-year' | 'invalid-runtime';

export interface MovieEditSessionDeps {
  api: MoviesApi;
  /**
   * 当前条目**取值函数**而不是值：父级在保存成功后会用新条目（recordVersion+1）替换 prop，
   * 若在这里按值捕获，后续保存会拿旧版本号 → 必然 409。2026-12-01 实测：剧集「编辑同步」用例
   * 因为第二次保存用旧版本而失败（抽屉停在编辑态、汇总行消失）。
   */
  getEntry: () => MediaEntryResponse;
  /** 抽屉自身的错误横幅（与打标/观看状态共用同一条展示通道）。 */
  error: Ref<string>;
  /** i18n 取词（组件注入，保持与界面同一词典）。 */
  t: (key: string, named?: Record<string, unknown>) => string;
  /** 错误 → 人类可读文案（注入以便单测断言不带 i18n 依赖）。 */
  describe: (error: unknown) => string;
  /** 保存失败/重新加载等瞬时反馈（toast 由组件提供）。 */
  pushToast: (message: string, tone: 'error' | 'info' | 'success') => void;
  /** 进入编辑态后聚焦首个字段（DOM 细节留在组件）。 */
  onEnterEdit: () => void;
  /** 退出编辑态后把焦点还给「编辑」按钮。 */
  onExitEdit: () => void;
  /** 无脏数据时真正关闭抽屉。 */
  onClose: () => void;
  onUpdated: (entry: MediaEntryResponse) => void;
  onSaved: (payload: { before: MediaSnapshot; updated: MediaEntryResponse }) => void;
}

export interface MovieEditSession {
  mode: Ref<MovieEditMode>;
  form: MovieEditForm;
  attempted: Ref<boolean>;
  yearError: ComputedRef<string>;
  runtimeError: ComputedRef<string>;
  saving: Ref<boolean>;
  confirmSave: Ref<boolean>;
  pendingDiscard: Ref<PendingDiscard>;
  conflict: Ref<MediaEntryResponse | null>;
  isDirty: ComputedRef<boolean>;
  startEdit: () => void;
  requestClose: () => boolean;
  requestCancelEdit: () => void;
  discardChanges: () => void;
  requestSave: () => SaveRequestResult;
  performSave: () => Promise<void>;
  loadConflictCurrent: () => void;
}

/** 空表单（查看态也持有它，避免 v-model 读到 undefined）。 */
function emptyForm(): MovieEditForm {
  return {
    title: '',
    originalTitle: '',
    year: '',
    runtime: '',
    genres: '',
    seasons: [],
    summary: '',
    posterUrl: '',
    backdropUrl: '',
    comment: '',
    status: 0,
    rating: 0,
    locked: false,
  };
}

export function useMovieEditSession(deps: MovieEditSessionDeps): MovieEditSession {
  const media = computed(() => deps.getEntry().media);
  const mode = ref<MovieEditMode>('view');
  const form = reactive<MovieEditForm>(emptyForm());
  const attempted = ref(false);
  const saving = ref(false);
  const confirmSave = ref(false);
  const pendingDiscard = ref<PendingDiscard>(null);
  const conflict = ref<MediaEntryResponse | null>(null);

  function loadForm(): void {
    const m = deps.getEntry().media;
    form.title = m.title ?? '';
    form.originalTitle = m.originalTitle ?? '';
    form.year = m.year == null ? '' : String(m.year);
    form.runtime = m.runtime == null ? '' : String(m.runtime);
    form.genres = m.genres.join('、');
    form.seasons = (m.seasons ?? []).map((season) => ({ ...season }));
    form.summary = m.summary ?? '';
    form.posterUrl = m.posterUrl ?? '';
    form.backdropUrl = m.backdropUrl ?? '';
    form.comment = m.comment ?? '';
    form.status = m.status;
    form.rating = m.rating;
    form.locked = m.locked;
  }

  /**
   * 编辑态才算脏：查看态 form 仍是启动时的空值，快照比较没有意义。
   * JSON 快照 + beforeunload 挂/摘 + 卸载清理统一在 useUnsavedGuard（创建对话框同源）。
   */
  const { isDirty, markClean } = useUnsavedGuard({ form, isArmed: () => mode.value === 'edit' });

  /**
   * 数字字段客户端校验：`type=number` 允许越界值/小数，旧实现 numOrNull 会**静默四舍五入或吞成 null**，
   * 用户以为保存成功。这里与 server zod 的范围对齐（year 1800-2200、runtime 0-10000 整数）。
   */
  const yearError = computed(() =>
    attempted.value && yearValidity(form.year) === 'invalid' ? deps.t('mv.detail.yearInvalid') : '',
  );
  const runtimeError = computed(() =>
    attempted.value && runtimeValidity(form.runtime) === 'invalid'
      ? deps.t('mv.detail.runtimeInvalid')
      : '',
  );

  function startEdit(): void {
    attempted.value = false;
    loadForm();
    markClean();
    deps.error.value = '';
    mode.value = 'edit';
    deps.onEnterEdit();
  }

  /**
   * 关闭闸门（Escape / 遮罩 / 关闭按钮共用）：编辑态且有未保存修改时不直接关闭，
   * 先弹确认框——此前会**静默丢弃**用户编辑。
   */
  function requestClose(): boolean {
    if (mode.value === 'edit' && isDirty.value) {
      pendingDiscard.value = 'close';
      return false;
    }
    return true;
  }

  /** 「取消」按钮：同样先确认，避免误点丢弃。 */
  function requestCancelEdit(): void {
    if (isDirty.value) {
      pendingDiscard.value = 'cancel';
      return;
    }
    mode.value = 'view';
    deps.onExitEdit();
  }

  /** 确认丢弃：按来源执行关闭或退回查看态（并重置表单）。 */
  function discardChanges(): void {
    const action = pendingDiscard.value;
    pendingDiscard.value = null;
    if (action === 'close') {
      deps.onClose();
      return;
    }
    loadForm();
    mode.value = 'view';
    deps.onExitEdit();
  }

  /**
   * 点击保存：先做域校验，再弹二次确认（携带当前记录版本），确认后才发 PATCH。
   *
   * 返回值是**具名结果**而不是布尔：组件据此决定把焦点移到哪个字段（`invalid-year` →
   * `#mv-year`），而「正在保存」不应该抢焦点。单测也用它区分三种早退路径。
   */
  function requestSave(): SaveRequestResult {
    attempted.value = true;
    if (yearError.value !== '') return 'invalid-year';
    if (runtimeError.value !== '') return 'invalid-runtime';
    if (saving.value) return 'saving';
    confirmSave.value = true;
    return 'confirm';
  }

  /** 表单 → PATCH 载荷（空串归一为 null；电视才带 seasons）。 */
  function toUpdateBody(): MediaUpdateRequest {
    const genres = form.genres
      .split(/[、,，]/)
      .map((s) => s.trim())
      .filter((s) => s !== '');
    return {
      expectedVersion: media.value.recordVersion,
      title: form.title.trim() === '' ? null : form.title.trim(),
      originalTitle: form.originalTitle.trim() === '' ? null : form.originalTitle.trim(),
      year: numOrNull(form.year),
      runtime: numOrNull(form.runtime),
      genres: genres.length > 0 ? genres : null,
      ...(media.value.kind === 'tv'
        ? { seasons: form.seasons.map((season) => ({ ...season })) }
        : {}),
      summary: form.summary.trim() === '' ? null : form.summary,
      posterUrl: form.posterUrl.trim() === '' ? null : form.posterUrl.trim(),
      backdropUrl: form.backdropUrl.trim() === '' ? null : form.backdropUrl.trim(),
      comment: form.comment.trim() === '' ? null : form.comment,
      status: form.status,
      rating: form.rating,
      locked: form.locked,
    };
  }

  /** PATCH（CAS）：expectedVersion = 当前读侧版本；域校验失败/冲突逐层呈现。 */
  async function performSave(): Promise<void> {
    if (saving.value) return;
    // 保存前快照：成功后 toast 提供「撤销」，按此快照回写
    const before = media.value;
    saving.value = true;
    deps.error.value = '';
    try {
      const updated = await deps.api.updateMedia(media.value.id, toUpdateBody());
      mode.value = 'view';
      confirmSave.value = false;
      deps.onUpdated(updated);
      deps.onSaved({ before, updated });
      deps.onExitEdit();
    } catch (e: unknown) {
      confirmSave.value = false;
      if (e instanceof MediaConflictError) {
        conflict.value = e.current;
      } else {
        deps.error.value = deps.describe(e);
        deps.pushToast(deps.t('mv.toast.saveFailed', { message: deps.error.value }), 'error');
      }
    } finally {
      saving.value = false;
    }
  }

  /** 409 冲突后「加载最新」：把服务端现值写回父级并退出编辑态。 */
  function loadConflictCurrent(): void {
    if (!conflict.value) return;
    deps.onUpdated(conflict.value);
    conflict.value = null;
    mode.value = 'view';
    deps.pushToast(deps.t('mv.toast.reloaded'), 'info');
    deps.onExitEdit();
  }

  return {
    mode,
    form: form as MovieEditForm,
    attempted,
    yearError,
    runtimeError,
    saving,
    confirmSave,
    pendingDiscard,
    conflict,
    isDirty,
    startEdit,
    requestClose,
    requestCancelEdit,
    discardChanges,
    requestSave,
    performSave,
    loadConflictCurrent,
  };
}
