<script setup lang="ts">
/** 电影详情抽屉：查看/编辑（CAS 冲突）+ 标注打标。 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from '../i18n';
import type { MediaEntryResponse, MediaSnapshot } from '@umm/contracts/api-media';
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
import { useMovieEditSession } from './use-movie-edit-session';
import UnsavedChangesDialog from './UnsavedChangesDialog.vue';
import { ApiHttpError, MediaConflictError, type MoviesApi } from './api';
import { describeError } from '../error-text';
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
  /** CAS 删除成功：携带完整条目供父级移除/提示撤销（ADR-130）。 */
  deleted: [entry: MediaEntryResponse];
}>();

const { t } = useI18n();
const media = computed(() => props.entry.media);
const coverImg = ref<HTMLImageElement | null>(null);
/** 大图加载失败 → 回落文字占位（避免破损图标）。 */
const posters = usePosterFailures();
const { coverAspect, onCoverLoad } = useProductCoverAspect(media, coverImg);

/**
 * 抽屉可见态：父级用 v-if 挂载本组件，挂载时 open 已是 true——依赖 UiDrawer 的 appear
 * 播放入场；关闭时先置 false 播放离场，afterLeave 再通知父级卸载（否则 v-if 直接跳过退场）。
 */
const drawerOpen = ref(true);
function beginClose(): void {
  if (!drawerOpen.value) return;
  drawerOpen.value = false;
}
/** 季/集浏览器重挂载键：补全到位或换条目时 +1，让内部导航对齐新数据。 */
const browserKey = ref(0);

const error = ref('');

const editButton = ref<{ focus: () => void } | null>(null);

/**
 * 退出编辑（保存/取消/放弃）后把焦点还给「编辑」按钮。
 * 进入编辑时「编辑」按钮会被卸载，浏览器会把焦点扔回 body —— 键盘用户因此丢失位置。
 */
async function focusEditButton(): Promise<void> {
  await nextTick();
  editButton.value?.focus();
}

/** 进入编辑：焦点落到第一个字段（而不是留在已消失的按钮上）。 */
async function focusFirstField(): Promise<void> {
  await nextTick();
  document.getElementById('mv-title')?.focus();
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

/**
 * 编辑会话状态机（ADR-058）：查看/编辑、脏标记闸门、域校验、CAS 保存与 409 冲突恢复。
 * 抽出前是约 175 行内联逻辑；本组件只保留焦点管理（依赖 DOM id 与视图过渡）。
 */
const session = useMovieEditSession({
  api: props.api,
  getEntry: () => props.entry,
  error,
  t,
  describe: (e) => describeError(e, t),
  pushToast: (message, tone) => pushToast(message, { tone }),
  onEnterEdit: () => void focusFirstField(),
  onExitEdit: () => void focusEditButton(),
  onClose: () => beginClose(),
  onUpdated: (entry) => emit('updated', entry),
  onSaved: (payload) => emit('saved', payload),
});
const {
  mode,
  form,
  yearError,
  runtimeError,
  saving,
  confirmSave,
  pendingDiscard,
  conflict,
  startEdit,
  requestClose,
  requestCancelEdit,
  discardChanges,
  performSave,
  loadConflictCurrent,
} = session;

const deleteOpen = ref(false);
const deleting = ref(false);
watch(
  () => props.entry.media.id,
  () => {
    deleteOpen.value = false;
    deleting.value = false;
  },
);

/**
 * CAS 删除：与保存共用 conflict 呈现；404 视为已删除（并发/重复点击），
 * 不让用户卡在一个已不存在的条目上。
 */
async function performDelete(): Promise<void> {
  if (deleting.value) return;
  deleting.value = true;
  error.value = '';
  try {
    await props.api.deleteMedia(media.value.id, media.value.recordVersion);
    deleteOpen.value = false;
    emit('deleted', props.entry);
    beginClose();
  } catch (e: unknown) {
    deleteOpen.value = false;
    if (e instanceof MediaConflictError) {
      conflict.value = e.current;
    } else if (e instanceof ApiHttpError && e.status === 404) {
      emit('deleted', props.entry);
      beginClose();
    } else {
      error.value = describeError(e, t);
      pushToast(t('mv.toast.deleteFailed', { message: error.value }), { tone: 'error' });
    }
  } finally {
    deleting.value = false;
  }
}

/** 保存入口：校验失败时把焦点移到出错字段（焦点策略留在组件里）。 */
function requestSave(): void {
  const result = session.requestSave();
  if (result === 'invalid-year') document.getElementById('mv-year')?.focus();
  if (result === 'invalid-runtime') document.getElementById('mv-runtime')?.focus();
}

function closeFromHeader(): void {
  if (requestClose()) beginClose();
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
    :open="drawerOpen"
    :label="media.title ?? media.id"
    panel-class="mv-drawer"
    :before-close="requestClose"
    @close="beginClose"
    @after-leave="emit('close')"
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
          <UiBadge v-if="media.locked" :title="t('mv.card.locked')">
            <UiIcon name="lock" :size="12" />
            <span class="sr-only">{{ t('mv.card.locked') }}</span>
          </UiBadge>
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
          <UiButton variant="danger" @click="deleteOpen = true">
            {{ t('mv.detail.delete') }}
          </UiButton>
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

    <UiConfirmDialog
      :open="deleteOpen"
      :title="t('mv.delete.title')"
      :hint="t('mv.delete.hint', { title: media.title ?? media.id })"
      :confirm-label="t('mv.delete.confirm')"
      :cancel-label="t('mv.detail.cancel')"
      :loading="deleting"
      :busy-label="t('mv.delete.busy')"
      tone="danger"
      @cancel="deleteOpen = false"
      @confirm="performDelete"
    />

    <!-- 未保存修改确认：抽屉内嵌套对话框，Escape 只关这个确认框 -->
    <UnsavedChangesDialog
      :open="pendingDiscard !== null"
      @close="pendingDiscard = null"
      @discard="discardChanges"
    />
  </UiDrawer>
</template>
