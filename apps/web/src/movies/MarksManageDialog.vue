<script setup lang="ts">
/**
 * 标注管理对话框：列表 + 行内改名/改色 + 删除。
 * 编辑态是纯 UI 状态，留在组件内；改名/删除的 API 调用交给父视图（统一错误横幅与刷新）。
 */
import { nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from '../i18n';
import type { MarkSummary } from '@umm/contracts/api-marks';
import {
  UiAlert,
  UiButton,
  UiChip,
  UiConfirmDialog,
  UiDialog,
  UiInput,
  pushToast,
} from '@umm/web-ui';

const props = defineProps<{
  open: boolean;
  marks: MarkSummary[];
}>();

const emit = defineEmits<{
  close: [];
  save: [payload: { id: string; name: string; color: string }, done: (ok: boolean) => void];
  remove: [mark: MarkSummary, done: (ok: boolean) => void];
}>();

const { t } = useI18n();

/**
 * 保存后我们把焦点还给「重命名」按钮。若保存是**回车**触发的，浏览器会把随后的
 * keypress 也投递给新焦点元素 → 合成一次 detail=0 的 click，直接又进入编辑态。
 * 用一个短窗口忽略这类键盘合成点击（鼠标点击 detail≥1 不受影响）。
 */
let suppressKeyboardClickUntil = 0;

/** 行内操作状态：保存/删除失败必须留在对话框里给反馈（横幅在模态框后面，用户看不到）。 */
const saving = ref(false);
const tableError = ref('');

/** 空名错误时输入框也要有 invalid 语义（顶部 alert 已播报，字段自身状态同样重要）。 */
const nameInvalid = ref(false);

/** 待确认删除的标注：删除不可撤销，必须先过二次确认。 */
const pendingDelete = ref<MarkSummary | null>(null);
/** 删除请求在途：确认框保持打开并显示 loading（不先关框，避免「点了没反应」空窗）。 */
const deleting = ref(false);

const editing = reactive<{ id: string | null; name: string; color: string }>({
  id: null,
  name: '',
  color: '#6d28d9',
});

function onRenameClick(mark: MarkSummary, event: MouseEvent): void {
  // 键盘合成点击（回车后的 keypress 落到本按钮）不重新进入编辑
  if (event.detail === 0 && Date.now() < suppressKeyboardClickUntil) return;
  startEdit(mark);
}

function startEdit(mark: MarkSummary): void {
  nameInvalid.value = false;
  tableError.value = '';
  editing.id = mark.id;
  editing.name = mark.name;
  editing.color = mark.color ?? '#6d28d9';
  // 进入行内编辑：焦点落到输入框（原「重命名」按钮已卸载，否则焦点会掉到 body）
  void nextTick(() => {
    document.querySelector<HTMLInputElement>('[data-mark-rename-input] input')?.focus();
  });
}

function submitEdit(): void {
  if (saving.value || editing.id === null) return;
  const name = editing.name.trim();
  if (name === '') {
    // 静默无反应是缺陷：空名给对话框内联错误（读屏也能听到）
    nameInvalid.value = true;
    tableError.value = t('mv.marks.nameRequired');
    void nextTick(() => {
      document.querySelector<HTMLInputElement>('[data-mark-rename-input] input')?.focus();
    });
    return;
  }
  const savedId = editing.id;
  saving.value = true;
  tableError.value = '';
  emit('save', { id: savedId, name, color: editing.color }, (ok) => {
    saving.value = false;
    if (!ok) {
      tableError.value = t('mv.marks.saveFailed');
      return;
    }
    editing.id = null;
    suppressKeyboardClickUntil = Date.now() + 400;
    void nextTick(() => {
      document.querySelector<HTMLButtonElement>(`[data-mark-rename="${savedId}"]`)?.focus();
    });
  });
}

/** 点删除只打开确认框；真正删除在确认后发生（不可撤销操作不得一击即删）。 */
function requestDelete(mark: MarkSummary): void {
  tableError.value = '';
  pendingDelete.value = mark;
}

function confirmDelete(): void {
  const mark = pendingDelete.value;
  if (!mark || deleting.value) return;
  runRemove(mark);
}

/**
 * 执行一次删除（含 toast 重试路径）：失败给 error toast +「重试」行动，
 * 重放同一 mark；成功清空对话框内错误条（父级负责成功 toast 与列表刷新）。
 */
function runRemove(mark: MarkSummary): void {
  deleting.value = true;
  emit('remove', mark, (ok) => {
    deleting.value = false;
    pendingDelete.value = null;
    if (ok) {
      tableError.value = '';
      return;
    }
    tableError.value = t('mv.marks.deleteFailed');
    pushToast(t('mv.marks.deleteFailed'), {
      tone: 'error',
      duration: 6000,
      actionLabel: t('mv.toast.retry'),
      onAction: () => {
        runRemove(mark);
      },
    });
  });
}

function cancelEdit(): void {
  nameInvalid.value = false;
  const id = editing.id;
  editing.id = null;
  void nextTick(() => {
    document.querySelector<HTMLButtonElement>(`[data-mark-rename="${id}"]`)?.focus();
  });
}

/** 用户开始改名字后立即撤掉 invalid（错误提示保留到下一次提交，留给读屏播报）。 */
watch(
  () => editing.name,
  (value) => {
    if (nameInvalid.value && value.trim() !== '') nameInvalid.value = false;
  },
);

// 关闭时退出编辑态，避免下次打开残留
watch(
  () => props.open,
  (open) => {
    if (!open) {
      editing.id = null;
      tableError.value = '';
      nameInvalid.value = false;
      pendingDelete.value = null;
      deleting.value = false;
    }
  },
);
</script>

<template>
  <UiDialog
    :open="open"
    :title="t('mv.marks.manage')"
    panel-class="mv-modal"
    @close="emit('close')"
  >
    <UiAlert v-if="tableError" tone="error" role="alert" class="mb-3">
      {{ tableError }}
    </UiAlert>
    <TransitionGroup
      tag="div"
      move-class="mv-rows-move"
      enter-active-class="mv-rows-enter-active"
      leave-active-class="mv-rows-leave-active"
      enter-from-class="mv-rows-enter-from"
      leave-to-class="mv-rows-leave-to"
    >
      <div v-for="mark in marks" :key="mark.id" class="mv-row mb-2">
        <template v-if="editing.id === mark.id">
          <UiInput
            v-model="editing.name"
            class="flex-1"
            data-mark-rename-input
            :aria-label="t('mv.marks.name')"
            required
            :invalid="nameInvalid"
            @enter="submitEdit"
          />
          <input
            v-model="editing.color"
            type="color"
            class="mv-color"
            :aria-label="t('mv.marks.color')"
          />
          <UiButton variant="primary" :loading="saving" @click="submitEdit">
            {{ t('mv.marks.save') }}
          </UiButton>
          <UiButton variant="ghost" @click="cancelEdit">
            {{ t('mv.marks.cancel') }}
          </UiButton>
        </template>
        <template v-else>
          <UiChip :color="mark.color ?? undefined" :interactive="false" class="flex-1">
            {{ mark.name }}
          </UiChip>
          <span class="mv-health">{{ t('mv.marks.usage', { count: mark.usageCount }) }}</span>
          <UiButton
            size="sm"
            variant="ghost"
            :data-mark-rename="mark.id"
            @click="onRenameClick(mark, $event)"
          >
            {{ t('mv.marks.edit') }}
          </UiButton>
          <UiButton size="sm" variant="ghost" @click="requestDelete(mark)">
            {{ t('mv.marks.delete') }}
          </UiButton>
        </template>
      </div>
    </TransitionGroup>
    <div v-if="marks.length === 0" class="mv-health">{{ t('mv.marks.empty') }}</div>
    <div class="flex justify-end pt-2">
      <UiButton variant="secondary" @click="emit('close')">{{ t('mv.marks.close') }}</UiButton>
    </div>

    <UiConfirmDialog
      :open="pendingDelete !== null"
      :title="t('mv.marks.deleteTitle', { name: pendingDelete?.name ?? '' })"
      :hint="t('mv.marks.deleteHint', { count: pendingDelete?.usageCount ?? 0 })"
      :confirm-label="t('mv.marks.deleteConfirm')"
      :cancel-label="t('mv.marks.cancel')"
      :loading="deleting"
      :busy-label="deleting ? t('mv.marks.deleting') : ''"
      @cancel="deleting ? undefined : (pendingDelete = null)"
      @confirm="confirmDelete"
    />
  </UiDialog>
</template>
