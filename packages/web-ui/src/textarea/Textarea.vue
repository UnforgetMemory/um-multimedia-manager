<script setup lang="ts">
/**
 * 多行输入原语（短评/简介）：`defineModel<string>`，行数可调，错误态用 danger 令牌。
 * 状态：hover 提亮描边、focus-visible 品牌环、invalid 转 danger、disabled 降透明度且不残留 hover。
 */
const model = defineModel<string>({ default: '' });

withDefaults(
  defineProps<{
    rows?: number;
    placeholder?: string;
    ariaLabel?: string;
    inputId?: string;
    invalid?: boolean;
    disabled?: boolean;
  }>(),
  { rows: 3, placeholder: '', ariaLabel: '', inputId: '', invalid: false, disabled: false },
);
</script>

<template>
  <textarea
    :id="inputId"
    v-model="model"
    :rows="rows"
    :placeholder="placeholder"
    :aria-label="ariaLabel || undefined"
    :aria-invalid="invalid || undefined"
    :disabled="disabled"
    class="w-full resize-y rounded-[var(--ui-radius-control)] border px-3 py-2 text-ui-body-sm text-ink transition-[border-color,box-shadow] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] [font-family:inherit] placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed"
    :class="
      disabled
        ? 'cursor-not-allowed border-line bg-surface opacity-60'
        : invalid
          ? 'border-danger bg-surface-2 hover:border-danger/80 focus-visible:outline-danger'
          : 'border-control-line bg-surface-2 hover:border-brand/60 focus-visible:border-brand focus-visible:outline-brand'
    "
  />
</template>
