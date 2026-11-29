<script setup lang="ts">
/**
 * 复选框原语：原生 `<input type="checkbox">` 承载语义与键盘（Space），自绘方框做视觉。
 * 消费方无 preflight：显式 `[font-family:inherit]` 与 `bg-*`/`border-*`，不落回 UA 样式。
 * 焦点环走 `peer-focus-visible`（2px 品牌、offset 2px），disabled 半透明且不响应交互。
 * `indeterminate` 走原生 `input.indeterminate`（AT 自动播报 mixed），视觉换成横杠。
 */
import { computed, onMounted, ref, useId, watch } from 'vue';
import UiIcon from '../icon/Icon.vue';

const model = defineModel<boolean>({ default: false });

const props = withDefaults(
  defineProps<{
    label: string;
    hint?: string;
    disabled?: boolean;
    inputId?: string;
    /** 半选（"部分选中"）：原生 input 的 indeterminate 属性，读屏自动播报 mixed。 */
    indeterminate?: boolean;
  }>(),
  { hint: '', disabled: false, inputId: '', indeterminate: false },
);

const input = ref<HTMLInputElement | null>(null);

/** indeterminate 只能通过 DOM 属性设置（没有同名 HTML 属性）。 */
function syncIndeterminate(): void {
  if (input.value) input.value.indeterminate = props.indeterminate;
}

// 首次必须在挂载后同步（immediate watch 跑在 input ref 赋值之前，会静默失败）
onMounted(syncIndeterminate);
watch(() => props.indeterminate, syncIndeterminate, { flush: 'post' });

const uid = useId();
const hintId = computed(() => `${uid}-hint`);

const rootClass = computed(() => [
  'inline-flex items-start gap-2.5 [font-family:inherit]',
  props.disabled ? 'cursor-not-allowed' : 'group cursor-pointer',
]);

const textClass = computed(() => [
  'flex min-w-0 flex-col gap-0.5',
  props.disabled ? 'opacity-50' : '',
]);
</script>

<template>
  <label
    :for="inputId || undefined"
    :class="rootClass"
    :data-checked="model ? 'true' : 'false'"
    :data-indeterminate="indeterminate ? 'true' : 'false'"
  >
    <span class="relative mt-0.5 inline-flex size-4 shrink-0 items-center justify-center">
      <input
        ref="input"
        :id="inputId || undefined"
        v-model="model"
        type="checkbox"
        :disabled="disabled"
        :aria-describedby="hint ? hintId : undefined"
        class="peer sr-only [font-family:inherit]"
      />
      <!-- 半选方框：独立元素互斥渲染（不用 class 覆盖，避开同特异性工具类冲突） -->
      <span
        v-if="indeterminate"
        class="ui-checkbox-mixed pointer-events-none absolute inset-0 rounded-[4px] border border-brand-solid bg-brand-solid peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand peer-disabled:opacity-50"
        aria-hidden="true"
      />
      <!-- 普通方框：选中态交给原生 peer-checked（受控/半受控接线都能正确反映 input 状态） -->
      <span
        v-else
        class="ui-checkbox-box pointer-events-none absolute inset-0 rounded-[4px] border border-control-line bg-surface transition-[background-color,border-color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] peer-checked:border-brand-solid peer-checked:bg-brand-solid peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand peer-disabled:opacity-50 group-hover:border-brand/70 peer-checked:group-hover:border-brand-solid"
        aria-hidden="true"
      />
      <!-- 勾号与横杠都常驻挂载，用 class 切换以保留缩放/淡入动画 -->
      <UiIcon
        class="ui-checkbox-check pointer-events-none absolute scale-75 text-brand-solid-ink opacity-0 transition-[opacity,scale] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-emphasized)] peer-checked:scale-100 peer-checked:opacity-100 peer-checked:duration-[var(--ui-dur-base)]"
        name="check"
        :size="12"
      />
      <!-- 半选：横杠（ARIA 由原生 input.indeterminate 自动表达为 mixed） -->
      <UiIcon
        class="ui-checkbox-mixed-mark pointer-events-none absolute text-brand-solid-ink transition-[opacity,scale] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-emphasized)]"
        :class="indeterminate ? 'scale-100 opacity-100' : 'scale-75 opacity-0'"
        name="minus"
        :size="12"
      />
    </span>
    <span :class="textClass">
      <span class="text-sm leading-5 text-ink">{{ label }}</span>
      <span v-if="hint" :id="hintId" class="text-xs leading-4 text-muted">{{ hint }}</span>
    </span>
  </label>
</template>
