<script setup lang="ts">
/**
 * 添加影片对话框：表单状态与校验在组件内，提交交给父视图调 API。
 * 关闭时清空表单（下次打开是干净的空表单，避免上次的失败输入残留）。
 */
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from '../i18n';
import { UiAlert, UiButton, UiDialog, UiField, UiInput, UiSelect } from '@umm/web-ui';
import UnsavedChangesDialog from './UnsavedChangesDialog.vue';
import { useUnsavedGuard } from './use-unsaved-guard';

export interface CreateMovieForm {
  kind: string;
  title: string;
  platform: string;
  providerId: string;
  storeKey: string;
  posterUrl: string;
}

const props = defineProps<{
  open: boolean;
  creating: boolean;
  /** 提交失败的内联错误（错误横幅在模态框后面，用户看不到）。 */
  error?: string;
  kindOptions: Array<{ value: string; label: string }>;
  /** 从当前类型 Tab 打开时，创建表单默认同类型（全部 Tab 回退 movie）。 */
  initialKind?: string;
}>();

const emit = defineEmits<{
  close: [];
  submit: [form: CreateMovieForm];
}>();

const { t } = useI18n();

/** 默认表单值（kind 由「当前类型 Tab」在打开时覆盖，属于布局上下文而非用户输入）。 */
const DEFAULTS: CreateMovieForm = {
  kind: 'movie',
  title: '',
  platform: 'douban',
  providerId: '',
  storeKey: '',
  posterUrl: '',
};

const form = reactive<CreateMovieForm>({ ...DEFAULTS });
/**
 * 关闭闸门用的脏判断：打开时把当前表单登记为干净基线——「当前类型 Tab」的默认 kind
 * 是布局上下文，不应算作用户输入。beforeunload 挂/摘与卸载清理在 useUnsavedGuard。
 */
const { isDirty, markClean } = useUnsavedGuard({
  form,
  isArmed: () => props.open,
});
/** 键示例跟随当前类型：book::id / tv::id / ...，避免所有类型都写 movie::。 */
const storeKeyPlaceholder = computed(() => `${form.kind}::1292052`);

/** 用户是否尝试过提交：用于「提交后才显示必填错误」（避免一打开就报错）。 */
const attempted = ref(false);
const titleError = computed(() =>
  attempted.value && form.title.trim() === '' ? t('mv.create.titleRequired') : '',
);
const providerError = computed(() =>
  attempted.value && form.providerId.trim() === '' ? t('mv.create.providerRequired') : '',
);

/** 待确认的放弃：真 = 已弹确认框。 */
const confirmDiscard = ref(false);

/**
 * 关闭闸门（Escape / 遮罩 / 取消按钮共用）：已输入内容时不直接丢弃，
 * 先弹「放弃未保存的修改？」——与详情编辑抽屉同一套保护。
 */
function requestClose(): boolean {
  // 创建请求在途时不关闭：否则父组件随后 toast/关闭会与"已关闭"状态打架，用户也看不到失败原因
  if (props.creating) return false;
  if (isDirty.value) {
    confirmDiscard.value = true;
    return false;
  }
  return true;
}

/** 取消按钮/自定义关闭：先过闸门。 */
function tryClose(): void {
  if (requestClose()) emit('close');
}

/** 确认放弃：直接关（父组件把 open 置 false，watch 会清空表单）。 */
function discardAndClose(): void {
  confirmDiscard.value = false;
  emit('close');
}

function reset(): void {
  attempted.value = false;
  form.title = '';
  form.providerId = '';
  form.storeKey = '';
  form.posterUrl = '';
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      form.kind = props.initialKind ?? DEFAULTS.kind;
      // 打开瞬间的 kind 属于布局上下文：登记为干净基线，不能一打开就判脏。
      markClean();
    }
    if (!open) {
      reset();
      confirmDiscard.value = false;
    }
  },
  // 本组件只在打开时挂载（父级 v-if）：首帧的 open=true 不会触发普通 watch，
  // 必须 immediate 才能把「当前类型 Tab」的默认 kind 灌进表单。
  { immediate: true },
);

function submit(): void {
  const title = form.title.trim();
  const providerId = form.providerId.trim();
  attempted.value = true;
  if (title === '' || providerId === '') {
    // 静默无反应是缺陷：把焦点送到第一个无效字段（读屏也能听到错误说明）
    const target = document.getElementById(title === '' ? 'mv-create-title' : 'mv-create-provider');
    target?.focus();
    return;
  }
  emit('submit', { ...form, title, providerId });
}
</script>

<template>
  <UiDialog
    :open="open"
    :title="t('mv.create.title')"
    :description="t('mv.create.description')"
    initial-focus="first"
    panel-class="mv-modal"
    :before-close="requestClose"
    @close="emit('close')"
  >
    <UiAlert v-if="props.error" tone="error" role="alert" class="mb-3">
      {{ props.error }}
    </UiAlert>
    <UiField :label="t('mv.create.kind')" for-id="mv-create-kind">
      <UiSelect input-id="mv-create-kind" v-model="form.kind" :options="kindOptions" />
    </UiField>
    <UiField :label="t('mv.create.name')" for-id="mv-create-title" :error="titleError">
      <UiInput
        input-id="mv-create-title"
        required
        v-model="form.title"
        :placeholder="t('mv.create.namePlaceholder')"
        :invalid="Boolean(titleError)"
        @enter="submit"
      />
    </UiField>
    <div class="mv-row">
      <UiField class="flex-1" :label="t('mv.create.platform')" for-id="mv-create-platform">
        <UiInput input-id="mv-create-platform" v-model="form.platform" />
      </UiField>
      <UiField
        class="flex-1"
        :label="t('mv.create.providerId')"
        for-id="mv-create-provider"
        :error="providerError"
      >
        <UiInput
          input-id="mv-create-provider"
          required
          v-model="form.providerId"
          placeholder="1292052"
          :invalid="Boolean(providerError)"
          @enter="submit"
        />
      </UiField>
    </div>
    <UiField :label="t('mv.create.storeKey')" for-id="mv-create-storekey">
      <UiInput
        input-id="mv-create-storekey"
        v-model="form.storeKey"
        :placeholder="storeKeyPlaceholder"
      />
    </UiField>
    <UiField :label="t('mv.create.poster')" for-id="mv-create-poster">
      <UiInput input-id="mv-create-poster" v-model="form.posterUrl" placeholder="https://…" />
    </UiField>
    <div class="flex justify-end gap-2 pt-2">
      <UiButton :disabled="creating" variant="ghost" @click="tryClose">{{
        t('mv.create.cancel')
      }}</UiButton>
      <UiButton variant="primary" :loading="creating" @click="submit">
        {{ creating ? t('mv.create.saving') : t('mv.create.submit') }}
      </UiButton>
    </div>

    <!-- 未保存输入的关闭确认（与详情抽屉共用组件；嵌套浮层由栈保证 Escape 只关本框） -->
    <UnsavedChangesDialog
      :open="confirmDiscard"
      @close="confirmDiscard = false"
      @discard="discardAndClose"
    />
  </UiDialog>
</template>
