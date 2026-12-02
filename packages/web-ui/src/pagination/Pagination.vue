<script setup lang="ts">
/**
 * 分页原语：上一页/下一页 + 位置文案；按钮复用 `UiButton size="sm"`，不重写按钮样式。
 * 大数据集（如 269 页）逐页点不现实：`jumpable` 提供一个「跳至页码」输入框（Enter/失焦提交、越界夹取）。
 * 禁用用原生 `disabled`（键盘/点击由 UA 抑制、AT 直接播报 disabled），不叠加 aria-disabled。
 * loading 时两个按钮一并禁用，避免翻页请求未完成时重复触发；位置文案 aria-live 礼貌播报。
 */
import { computed, ref, useId, watch } from 'vue';
import UiButton from '../button/Button.vue';

const props = withDefaults(
  defineProps<{
    offset: number;
    limit: number;
    /** 总条数：提供时显示「第 X / Y 页」与首/尾页按钮（大数据集必备，269 页只能一页页点太糟）。 */
    total?: number;
    hasPrev?: boolean;
    hasNext?: boolean;
    loading?: boolean;
    prevLabel?: string;
    nextLabel?: string;
    firstLabel?: string;
    lastLabel?: string;
    statusLabel?: string;
    loadingLabel?: string;
    ariaLabel?: string;
    /** 页码文案（如「第 3 / 269 页」）：由消费方翻译后传入；缺省用中文兜底。 */
    pageText?: string;
    /** 显示「跳至页码」输入框（多页时才有意义）：Enter/失焦提交，越界自动夹取。 */
    jumpable?: boolean;
    /** 跳转输入的可见标签与无障碍名。 */
    jumpLabel?: string;
    /** 有效页码范围提示前缀（接到输入框的 aria-describedby：读屏能听到「范围 1–269」）。 */
    jumpRangeLabel?: string;
  }>(),
  {
    hasPrev: false,
    hasNext: false,
    loading: false,
    total: 0,
    prevLabel: '‹',
    nextLabel: '›',
    firstLabel: '«',
    lastLabel: '»',
    statusLabel: '',
    loadingLabel: 'Loading…',
    ariaLabel: 'Pagination',
    pageText: '',
    jumpable: false,
    jumpLabel: 'Go to page',
    jumpRangeLabel: 'Range',
  },
);

const emit = defineEmits<{ prev: []; next: []; first: []; last: []; jump: [offset: number] }>();

const rangeLabel = computed(() => {
  if (props.statusLabel) return props.statusLabel;
  return `${props.offset + 1}–${props.offset + props.limit}`;
});
const prevDisabled = computed(() => !props.hasPrev || props.loading);
const nextDisabled = computed(() => !props.hasNext || props.loading);
/** 页数只在提供 total 时计算（limit 为 0 时退化为 1 页，避免除零）。 */
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.limit))));
const currentPage = computed(() => Math.floor(props.offset / Math.max(1, props.limit)) + 1);
const showJump = computed(() => props.total > 0);
const firstDisabled = computed(() => props.loading || currentPage.value <= 1);
const lastDisabled = computed(() => props.loading || currentPage.value >= pageCount.value);

// ==================== 跳至页码 ====================
const jumpInputId = useId();
const jumpRangeId = useId();
const jumpValue = ref(String(currentPage.value));
/** 聚焦期间不跟随外部翻页改写输入（否则用户正在输入时被覆盖）。 */
const jumpFocused = ref(false);
watch(currentPage, (page) => {
  if (!jumpFocused.value) jumpValue.value = String(page);
});
const showJumpInput = computed(() => props.jumpable && pageCount.value > 1);
const jumpRangeText = computed(() => `${props.jumpRangeLabel} 1–${pageCount.value}`);

function onJumpInput(event: Event): void {
  const target = event.target as HTMLInputElement;
  const digits = target.value.replace(/\D/g, '').slice(0, 4);
  target.value = digits;
  jumpValue.value = digits;
}

function commitJump(): void {
  const parsed = Number.parseInt(jumpValue.value, 10);
  if (!Number.isFinite(parsed)) {
    jumpValue.value = String(currentPage.value);
    return;
  }
  const page = Math.min(Math.max(parsed, 1), pageCount.value);
  jumpValue.value = String(page);
  if (page === currentPage.value) return;
  emit('jump', (page - 1) * props.limit);
}
</script>

<template>
  <nav
    :aria-label="ariaLabel"
    :aria-busy="loading || undefined"
    class="flex w-fit flex-wrap items-center justify-start gap-3 self-start text-ui-body-sm [font-family:inherit] max-sm:justify-center"
  >
    <template v-if="showJump">
      <UiButton size="sm" type="button" :disabled="firstDisabled" @click="emit('first')">
        {{ firstLabel }}
      </UiButton>
    </template>
    <UiButton size="sm" type="button" :disabled="prevDisabled" @click="emit('prev')">
      {{ prevLabel }}
    </UiButton>
    <span class="text-muted" aria-live="polite">{{ rangeLabel }}</span>
    <span v-if="showJump" class="text-muted tabular-nums">
      {{ pageText || `${currentPage} / ${pageCount}` }}
    </span>
    <span v-if="showJumpInput" class="flex items-center gap-1.5 text-muted">
      <label :for="jumpInputId" class="whitespace-nowrap">{{ jumpLabel }}</label>
      <input
        :id="jumpInputId"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        class="h-[var(--ui-control-sm)] w-14 rounded-[var(--ui-radius-control)] border border-control-line bg-surface px-1 text-center text-ui-body-sm tabular-nums text-ink [font-family:inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:pointer-events-none disabled:opacity-50"
        :value="jumpValue"
        :aria-describedby="jumpRangeId"
        :disabled="loading"
        @input="onJumpInput"
        @focus="jumpFocused = true"
        @blur="
          jumpFocused = false;
          commitJump();
        "
        @keydown.enter="commitJump"
        @keydown.esc="jumpValue = String(currentPage)"
      />
      <span :id="jumpRangeId" class="sr-only">{{ jumpRangeText }}</span>
    </span>
    <span v-if="loading" class="text-muted" role="status">{{ loadingLabel }}</span>
    <UiButton size="sm" type="button" :disabled="nextDisabled" @click="emit('next')">
      {{ nextLabel }}
    </UiButton>
    <template v-if="showJump">
      <UiButton size="sm" type="button" :disabled="lastDisabled" @click="emit('last')">
        {{ lastLabel }}
      </UiButton>
    </template>
  </nav>
</template>
