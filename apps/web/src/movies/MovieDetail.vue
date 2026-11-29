<script setup lang="ts">
/** 电影详情抽屉：查看/编辑（CAS 冲突）+ 标注打标。 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from '../i18n';
import type { MediaEntryResponse, MediaSeason, MediaSnapshot } from '@umm/contracts/api-media';
import type { MarkDef } from '@umm/contracts/api-marks';
import {
  UiAlert,
  UiBadge,
  UiButton,
  UiCheckbox,
  UiIcon,
  UiIconButton,
  UiChip,
  UiConfirmDialog,
  UiDrawer,
  UiField,
  UiInput,
  UiRating,
  UiSegmentedControl,
  UiTextarea,
  UiTooltip,
  pushToast,
} from '@umm/web-ui';
import ConflictRecovery from './ConflictRecovery.vue';
import MovieEditMetadata from './MovieEditMetadata.vue';
import MovieFacts from './MovieFacts.vue';
import { kindIcon, kindVerb } from './media-kind-presentation';
import { createEpisodeWatchWriter, createSeasonWatchWriter } from './episode-watch';
import { resetMarkCreateOperation, resolveMarkCreateOperation } from './create-operation';
import { useProductCoverAspect } from './use-product-cover-aspect';
import { useUnsavedGuard } from './use-unsaved-guard';
import UnsavedChangesDialog from './UnsavedChangesDialog.vue';
import { MediaConflictError, type MoviesApi } from './api';
import { describeError } from '../error-text';
import { numOrNull, runtimeValidity, yearValidity } from './media-number-fields';
import { usePosterFailures } from './use-poster-failures';
const props = defineProps<{
  entry: MediaEntryResponse;
  allMarks: MarkDef[];
  api: MoviesApi;
  initialSeasonIndex?: number | null;
  initialEpisodeNumber?: number | null;
}>();
const emit = defineEmits<{
  close: [];
  updated: [entry: MediaEntryResponse];
  /** 保存成功（父级负责 toast + 撤销动作：组件卸载后撤销仍可用）。 */
  saved: [payload: { before: MediaSnapshot; updated: MediaEntryResponse }];
  'marks-changed': [];
  'route-change': [change: { seasonIndex?: number; episodeNumber?: number }];
}>();

const { t } = useI18n();
const media = computed(() => props.entry.media);
const coverImg = ref<HTMLImageElement | null>(null);
/** 大图加载失败 → 回落文字占位（避免破损图标）。 */
const posters = usePosterFailures();
const { coverAspect, onCoverLoad } = useProductCoverAspect(media, coverImg);

const mode = ref<'view' | 'edit'>('view');
/** 季/集浏览器重挂载键：补全到位或换条目时 +1，让内部导航对齐新数据。 */
const browserKey = ref(0);
const saving = ref(false);
const confirmSave = ref(false);
const error = ref('');
const conflict = ref<MediaEntryResponse | null>(null);

watch(
  () => props.entry.media.id,
  () => {
    mode.value = 'view';
    error.value = '';
    conflict.value = null;
    confirmSave.value = false;
  },
);

/**
 * 列表只带季摘要（§116），打开详情后会把全量明细补全进来——**同一个 id 换了一份
 * seasons 引用**。若只监听 id，内部季/集导航仍指向摘要数据（集墙无标题）。
 * 这里监听 seasons 引用变化，把新明细同步进已打开的季/集导航。
 */
watch(
  () => props.entry.media.seasons,
  (next, prev) => {
    if (next === prev) return;
    // 编辑态不打断用户输入（保存返回的条目已是最新，无需重灌）
    if (mode.value === 'edit') return;
    // 内部导航状态由 TvSeriesBrowser 自持；重新挂载即可对齐新数据
    browserKey.value += 1;
  },
);

const form = reactive({
  title: '',
  originalTitle: '',
  year: '' as string,
  runtime: '' as string,
  genres: '',
  seasons: [] as MediaSeason[],
  summary: '',
  posterUrl: '',
  backdropUrl: '',
  comment: '',
  status: 0,
  rating: 0,
  locked: false,
});

function loadForm(): void {
  const m = props.entry.media;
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
const { isDirty, markClean } = useUnsavedGuard({
  form,
  isArmed: () => mode.value === 'edit',
});

/** 待确认的丢弃动作：close=关抽屉，cancel=退出编辑。 */
const pendingDiscard = ref<'close' | 'cancel' | null>(null);

const editButton = ref<{ focus: () => void } | null>(null);

/**
 * 退出编辑（保存/取消/放弃）后把焦点还给「编辑」按钮。
 * 进入编辑时「编辑」按钮会被卸载，浏览器会把焦点扔回 body —— 键盘用户因此丢失位置。
 */
async function focusEditButton(): Promise<void> {
  await nextTick();
  editButton.value?.focus();
}

/**
 * 查看/编辑切换过渡结束（out-in）后聚焦新态的第一个可操作元素：
 * 进入编辑 → 标题字段；回到查看 → 「编辑」按钮。焦点不能掉到 body。
 */
function onModeSettled(): void {
  // 只在「焦点因旧内容卸载掉到 body」时才接管；用户/测试已自行聚焦其它控件则不抢
  const active = document.activeElement;
  if (active && active !== document.body) return;
  if (mode.value === 'edit') void focusFirstField();
  else void focusEditButton();
}

/** 进入编辑：焦点落到第一个字段（而不是留在已消失的按钮上）。 */
async function focusFirstField(): Promise<void> {
  await nextTick();
  document.getElementById('mv-title')?.focus();
}

function startEdit(): void {
  attempted.value = false;
  loadForm();
  markClean();
  error.value = '';
  mode.value = 'edit';
  void focusFirstField();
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
  void focusEditButton();
}

/** 确认丢弃：按来源执行关闭或退回查看态（并重置表单）。 */
function discardChanges(): void {
  const action = pendingDiscard.value;
  pendingDiscard.value = null;
  if (action === 'close') {
    emit('close');
    return;
  }
  loadForm();
  mode.value = 'view';
  void focusEditButton();
}

function closeFromHeader(): void {
  if (requestClose()) emit('close');
}

/** 用户是否尝试过保存（提交后才显示校验错误，避免一进编辑态就红）。 */
const attempted = ref(false);

/**
 * 数字字段客户端校验：`type=number` 允许越界值/小数，旧实现 numOrNull 会**静默四舍五入或吞成 null**，
 * 用户以为保存成功。这里与 server zod 的范围对齐（year 1800-2200、runtime 0-10000 整数）。
 */
const yearError = computed(() => {
  if (!attempted.value) return '';
  return yearValidity(form.year) === 'invalid' ? t('mv.detail.yearInvalid') : '';
});
const runtimeError = computed(() => {
  if (!attempted.value) return '';
  return runtimeValidity(form.runtime) === 'invalid' ? t('mv.detail.runtimeInvalid') : '';
});

/** 点击保存：先做域校验，再弹二次确认（携带当前记录版本），确认后才发 PATCH。 */
function requestSave(): void {
  attempted.value = true;
  if (yearError.value !== '' || runtimeError.value !== '') {
    const target = document.getElementById(yearError.value !== '' ? 'mv-year' : 'mv-runtime');
    target?.focus();
    return;
  }
  if (saving.value) return;
  confirmSave.value = true;
}

/** PATCH（CAS）：expectedVersion = 当前读侧版本；域校验失败/冲突逐层呈现。 */
async function performSave(): Promise<void> {
  if (saving.value) return;
  // 保存前快照：成功后 toast 提供「撤销」，按此快照回写
  const before = media.value;
  saving.value = true;
  error.value = '';
  try {
    const genres = form.genres
      .split(/[、,，]/)
      .map((s) => s.trim())
      .filter((s) => s !== '');
    const updated = await props.api.updateMedia(media.value.id, {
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
    });
    mode.value = 'view';
    confirmSave.value = false;
    emit('updated', updated);
    emit('saved', { before, updated });
    void focusEditButton();
  } catch (e: unknown) {
    confirmSave.value = false;
    if (e instanceof MediaConflictError) {
      conflict.value = e.current;
    } else {
      error.value = describeError(e, t);
      pushToast(t('mv.toast.saveFailed', { message: error.value }), { tone: 'error' });
    }
  } finally {
    saving.value = false;
  }
}
const watchDeps = {
  api: props.api,
  getEntry: () => props.entry,
  onOptimistic: (entry: MediaEntryResponse) => emit('updated', entry),
  onRollback: (entry: MediaEntryResponse) => emit('updated', entry),
  onUpdated: (updated: MediaEntryResponse) => emit('updated', updated),
  onSaved: (before: MediaSnapshot, updated: MediaEntryResponse) =>
    emit('saved', { before, updated }),
  onConflict: (current: MediaEntryResponse) => {
    conflict.value = current;
  },
  onError: (e: unknown) => {
    error.value = describeError(e, t);
    pushToast(t('mv.toast.saveFailed', { message: error.value }), { tone: 'error' });
  },
};
const setEpisodeStatus = createEpisodeWatchWriter(watchDeps);
const setSeasonStatus = createSeasonWatchWriter(watchDeps);
function loadConflictCurrent(): void {
  if (!conflict.value) return;
  emit('updated', conflict.value);
  conflict.value = null;
  mode.value = 'view';
  pushToast(t('mv.toast.reloaded'), { tone: 'info' });
  void focusEditButton();
}

const STATUS_CODES = [0, 1, 2, 3] as const;

const currentMarkIds = computed(() => new Set(props.entry.marks.map((m) => m.id)));
const tagging = ref(false);

/** 编辑态状态分段控件（字符串 value 与 UiSegmentedControl 对齐）。 */
const statusModel = computed({
  get: (): string => String(form.status),
  set: (value: string) => {
    form.status = Number(value);
  },
});
const statusOptions = computed(() =>
  STATUS_CODES.map((code) => ({
    value: String(code),
    label: t(`mv.status.${kindVerb(media.value.kind)}.${code}`),
  })),
);

async function toggleMark(mark: MarkDef): Promise<void> {
  if (tagging.value) return;
  tagging.value = true;
  error.value = '';
  try {
    const next = new Set(currentMarkIds.value);
    if (next.has(mark.id)) next.delete(mark.id);
    else next.add(mark.id);
    const result = await props.api.setMediaMarks(media.value.id, [...next]);
    emit('updated', { ...props.entry, marks: result.marks });
    emit('marks-changed');
  } catch (e: unknown) {
    error.value = describeError(e, t);
  } finally {
    tagging.value = false;
  }
}

const newMark = reactive({ open: false, name: '', color: '#6d28d9' });

/** 新建标注空名的字段 invalid 语义（与抽屉 alert 双通道）。 */
const newMarkInvalid = ref(false);

/** 打开新建标注：清掉上一次的空名错误。 */
function openNewMark(): void {
  newMarkInvalid.value = false;
  newMark.open = true;
}

watch(
  () => newMark.name,
  (value) => {
    if (newMarkInvalid.value && value.trim() !== '') newMarkInvalid.value = false;
  },
);

async function createAndTag(): Promise<void> {
  const name = newMark.name.trim();

  if (name === '') {
    error.value = t('mv.marks.nameRequired');
    newMarkInvalid.value = true;
    return;
  }
  if (tagging.value) return;
  tagging.value = true;
  error.value = '';
  try {
    const request = { name, color: newMark.color };
    const operationId = resolveMarkCreateOperation(request);
    const created = await props.api.createMark({ ...request, operationId });
    const next = [...currentMarkIds.value, created.mark.id];
    const result = await props.api.setMediaMarks(media.value.id, next);
    emit('updated', { ...props.entry, marks: result.marks });
    emit('marks-changed');
    newMark.open = false;
    newMark.name = '';
    newMarkInvalid.value = false;
    resetMarkCreateOperation();
    pushToast(t('mv.toast.markCreated', { name }), { tone: 'success' });
  } catch (e: unknown) {
    error.value = describeError(e, t);
  } finally {
    tagging.value = false;
  }
}
</script>

<template>
  <UiDrawer
    :open="true"
    :label="media.title ?? media.id"
    panel-class="mv-drawer"
    :before-close="requestClose"
    @close="emit('close')"
  >
    <UiAlert v-if="error" tone="error" role="alert" class="mb-3">{{ error }}</UiAlert>
    <ConflictRecovery
      v-if="conflict"
      :current="conflict"
      @load="loadConflictCurrent"
      @dismiss="conflict = null"
    />

    <header>
      <div class="big-poster" :data-kind="media.kind" :style="{ '--mv-cover-aspect': coverAspect }">
        <img
          v-if="media.posterUrl && !posters.failed(media.posterUrl)"
          :src="media.posterUrl"
          :alt="media.title ?? ''"
          @load="onCoverLoad"
          @error="posters.markFailed(media.posterUrl)"
        />
        <span v-else class="fallback">
          <UiIcon class="fallback-icon" :name="kindIcon(media.kind)" :size="28" />
          <span>{{ media.title ?? t('mv.card.noPoster') }}</span>
        </span>
      </div>
      <div style="flex: 1; min-width: 0">
        <h2>{{ media.title ?? media.id }}</h2>
        <div v-if="media.originalTitle" class="original">{{ media.originalTitle }}</div>
        <div class="mv-row" style="margin-top: 6px">
          <UiBadge :status="media.status">{{
            t(`mv.status.${kindVerb(media.kind)}.${media.status}`)
          }}</UiBadge>
          <UiBadge v-if="media.rating > 0">★ {{ media.rating }}</UiBadge>
          <UiBadge v-if="media.locked">🔒</UiBadge>
        </div>
      </div>
      <UiTooltip :label="t('mv.detail.close')">
        <UiIconButton size="sm" :label="t('mv.detail.close')" @click="closeFromHeader">
          <span aria-hidden="true">×</span>
        </UiIconButton>
      </UiTooltip>
    </header>

    <!-- ==================== 查看/编辑切换（过渡，reduce-motion 由主题全局兜底） ==================== -->
    <Transition
      mode="out-in"
      enter-active-class="mv-swap-enter-active"
      leave-active-class="mv-swap-leave-active"
      enter-from-class="mv-swap-enter-from"
      leave-to-class="mv-swap-leave-to"
      @after-enter="onModeSettled"
    >
      <div v-if="mode === 'view'" key="view">
        <MovieFacts
          :entry="entry"
          :initial-season-index="initialSeasonIndex ?? null"
          :initial-episode-number="initialEpisodeNumber ?? null"
          :browser-key="browserKey"
          @route-change="emit('route-change', $event)"
          @set-episode="setEpisodeStatus"
          @set-season="setSeasonStatus"
        />

        <section class="mv-section">
          <h3>{{ t('mv.detail.marks') }}</h3>
          <div class="mv-row">
            <UiChip
              v-for="mark in allMarks"
              :key="mark.id"
              :color="mark.color ?? undefined"
              :pressed="currentMarkIds.has(mark.id)"
              :disabled="tagging"
              @click="toggleMark(mark)"
            >
              {{ mark.name }}
            </UiChip>
            <UiButton v-if="!newMark.open" variant="ghost" @click="openNewMark()">
              ＋ {{ t('mv.marks.new') }}
            </UiButton>
          </div>
          <div v-if="newMark.open" class="mv-row" style="margin-top: 10px">
            <UiInput
              v-model="newMark.name"
              class="flex-1"
              :invalid="newMarkInvalid"
              :aria-label="t('mv.marks.name')"
              :placeholder="t('mv.marks.namePlaceholder')"
              @enter="createAndTag"
            />
            <input
              v-model="newMark.color"
              type="color"
              class="mv-color"
              :aria-label="t('mv.marks.color')"
            />
            <UiButton variant="primary" :disabled="tagging" @click="createAndTag">
              {{ t('mv.marks.create') }}
            </UiButton>
          </div>
        </section>

        <div class="mv-row mv-drawer-actions">
          <UiButton ref="editButton" variant="primary" @click="startEdit">
            {{ t('mv.detail.edit') }}
          </UiButton>
        </div>
      </div>

      <!-- ==================== 编辑模式 ==================== -->
      <div v-else key="edit">
        <section class="mv-section">
          <h3>{{ t('mv.detail.myRating') }}</h3>
          <div class="mv-row">
            <UiSegmentedControl v-model="statusModel" :options="statusOptions" />
          </div>
          <div class="mv-row" style="margin-top: 10px">
            <UiRating
              v-model="form.rating"
              :max="10"
              :step="2"
              :label="t('mv.detail.ratingLabel')"
              :value-text="form.rating > 0 ? `${form.rating} / 10` : t('mv.detail.unrated')"
            />
          </div>
          <UiField class="mt-3" :label="t('mv.detail.comment')" for-id="mv-comment">
            <UiTextarea input-id="mv-comment" v-model="form.comment" />
          </UiField>
          <UiCheckbox v-model="form.locked" :label="t('mv.detail.lockToggle')" input-id="mv-lock" />
        </section>

        <MovieEditMetadata
          :form="form"
          :kind="media.kind"
          :year-error="yearError"
          :runtime-error="runtimeError"
        />

        <div class="mv-row mv-drawer-actions">
          <UiButton variant="primary" :loading="saving" @click="requestSave">
            {{ saving ? t('mv.detail.saving') : t('mv.detail.save') }}
          </UiButton>
          <UiButton variant="ghost" @click="requestCancelEdit">
            {{ t('mv.detail.cancel') }}
          </UiButton>
        </div>
      </div>
    </Transition>

    <!-- 保存二次确认：确认后才发 PATCH（展示当前记录版本） -->
    <UiConfirmDialog
      :open="confirmSave"
      :title="t('mv.save.title')"
      :hint="
        t('mv.save.hint', {
          title: media.title ?? media.id,
          version: media.recordVersion,
        })
      "
      :confirm-label="t('mv.save.confirm')"
      :cancel-label="t('mv.save.keep')"
      :loading="saving"
      :busy-label="saving ? t('mv.save.busy') : ''"
      tone="primary"
      @cancel="confirmSave = false"
      @confirm="performSave"
    />

    <!-- 未保存修改确认：抽屉内嵌套对话框，Escape 只关这个确认框 -->
    <UnsavedChangesDialog
      :open="pendingDiscard !== null"
      @close="pendingDiscard = null"
      @discard="discardChanges"
    />
  </UiDrawer>
</template>
