<script setup lang="ts">
/**
 * 单行输入原语：pill（搜索）/ box（表单）两种外形；prefix 插槽放图标；`clearable` 提供清空（×）按钮。
 * type="search" 必须**压掉 Chromium 自带的取消按钮**（::-webkit-search-cancel-button）：
 * 否则有值时会出现两个 ×（原生蓝色 + 自绘灰色）。
 * type="number" 必须**压掉原生步进器**（::-webkit-inner/outer-spin-button）：深色主题下它带一块
 * 浅色方块底，与设计语言冲突；隐藏后 ↑/↓ 键仍可加减（键盘步进是原生行为，不依赖按钮）。
 * 这两类伪元素都无法用 getComputedStyle 断言，由截图证据 + 这里的工具类共同守住。
 * 聚焦环走 focus-within（整壳），错误态用 danger 令牌；v-model 语义等同原生 input。
 * 状态：hover 提亮描边、focus-within 品牌环、invalid 转 danger、disabled 降透明度且不残留 hover。
 */
import { computed, nextTick, ref } from 'vue';
import type { HTMLAttributes } from 'vue';

const model = defineModel<string>({ default: '' });

const props = withDefaults(
  defineProps<{
    type?: 'text' | 'search' | 'url' | 'number' | 'password';
    shape?: 'pill' | 'box';
    placeholder?: string;
    ariaLabel?: string;
    inputId?: string;
    inputClass?: HTMLAttributes['class'];
    name?: string;
    autocomplete?: string;
    title?: string;
    min?: number | string;
    max?: number | string;
    invalid?: boolean;
    disabled?: boolean;
    /** 有值时显示清空按钮（搜索框标配）；清空后把焦点还给输入框，可继续输入。 */
    clearable?: boolean;
    /** 清空按钮的无障碍名（有文字会读，无文字按钮必须给）。 */
    clearLabel?: string;
    /** 快捷键声明（如 "/"）：落到**内层 input**，读屏的「键盘快捷键」列表可发现。 */
    ariaKeyshortcuts?: string;
    /** 必填语义：只加 `aria-required`（不做原生约束，校验由消费方负责）。 */
    required?: boolean;
    /** 帮助/错误说明的 id（落到**内层 input**，读屏能在聚焦时读到）。 */
    ariaDescribedby?: string;
  }>(),
  {
    type: 'text',
    shape: 'box',
    placeholder: '',
    ariaLabel: '',
    inputId: '',
    inputClass: '',
    name: '',
    autocomplete: '',
    title: '',
    invalid: false,
    disabled: false,
    clearable: false,
    clearLabel: 'Clear',
    ariaKeyshortcuts: '',
    ariaDescribedby: '',
  },
);

/**
 * `keydown` 必须显式声明并转发：不声明时监听器只会作为属性落到**根 span**，
 * `@keydown.enter="…"` 看起来挂上了、实际永不触发（实测：行内改名/新建按钮回车都不提交）。
 */
const emit = defineEmits<{
  keydown: [event: KeyboardEvent];
  enter: [event: KeyboardEvent];
  blur: [event: FocusEvent];
}>();

const input = ref<HTMLInputElement | null>(null);
const showClear = computed(() => props.clearable && !props.disabled && model.value !== '');

/** 清空并把焦点还给输入框（搜索场景下用户通常要继续输入）。 */
function clear(): void {
  model.value = '';
  void nextTick(() => input.value?.focus());
}

/** 内层键盘事件：都转发 keydown；Enter 另发 `enter`（组件上 @keydown.enter 修饰符不可靠）。 */
function onInnerKeydown(event: KeyboardEvent): void {
  emit('keydown', event);
  if (event.key === 'Enter') {
    emit('enter', event);
  }
}

function onInnerBlur(event: FocusEvent): void {
  emit('blur', event);
}

function focus(): void {
  input.value?.focus();
}

function getSelectionStart(): number | null {
  return input.value?.selectionStart ?? null;
}

function getValue(): string {
  return input.value?.value ?? '';
}

function setSelectionRange(start: number, end: number): void {
  input.value?.setSelectionRange(start, end);
}

defineExpose({ focus, getSelectionStart, getValue, setSelectionRange });

const wrapperClass = computed(() => [
  'flex h-[var(--ui-control-md)] w-full items-center gap-2 border bg-surface px-3.5 transition-[border-color,background-color,box-shadow] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)]',
  props.shape === 'pill' ? 'rounded-full' : 'rounded-[var(--ui-radius-control)]',
  props.disabled
    ? 'cursor-not-allowed border-line opacity-60'
    : props.invalid
      ? 'border-danger hover:border-danger/80 focus-within:outline-danger'
      : 'border-control-line hover:border-brand/60 focus-within:border-brand focus-within:outline-brand',
  'focus-within:outline-2 focus-within:outline-offset-2',
]);
</script>

<template>
  <span :class="wrapperClass">
    <slot name="prefix" />
    <input
      ref="input"
      :id="inputId"
      @keydown="onInnerKeydown"
      @blur="onInnerBlur"
      v-model="model"
      :type="type"
      :name="name || undefined"
      :autocomplete="autocomplete || undefined"
      :title="title || undefined"
      :min="min"
      :max="max"
      :placeholder="placeholder"
      :aria-label="ariaLabel || undefined"
      :aria-invalid="invalid || undefined"
      :aria-keyshortcuts="ariaKeyshortcuts || undefined"
      :aria-describedby="ariaDescribedby || undefined"
      :aria-required="required || undefined"
      :disabled="disabled"
      class="h-full w-full border-0 bg-transparent py-0 text-ui-body-sm text-ink outline-none [font-family:inherit] placeholder:text-muted [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden disabled:cursor-not-allowed"
      :class="inputClass"
    />
    <button
      v-if="showClear"
      type="button"
      class="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ui-body leading-none text-muted transition-[background-color,color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] [font-family:inherit] hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      :aria-label="clearLabel"
      @click="clear"
    >
      <span aria-hidden="true">×</span>
    </button>
  </span>
</template>
