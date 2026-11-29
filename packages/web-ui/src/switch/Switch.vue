<script setup lang="ts">
/**
 * 开关原语：`role="switch"` + `aria-checked`（原生 button，Space/Enter 可切换）。
 * 受控单布尔值；尺寸 sm/md 两档；禁用态不响应点击且不残留 hover。
 *
 * 视觉：轨道 off = surface-2 + line-strong 描边，on = brand；滑块用 surface + shadow-card，
 * 位移与时长走 `--ui-dur-fast` / `--ui-ease-standard`；焦点环 2px 品牌。
 * 与 UiCheckbox 的分工：多组互斥选项用 Checkbox，单个「开/关」用 Switch（读屏播报 on/off）。
 */
const model = defineModel<boolean>({ default: false });

withDefaults(defineProps<{ disabled?: boolean; size?: 'sm' | 'md' }>(), {
  disabled: false,
  size: 'md',
});
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="model"
    :disabled="disabled"
    class="relative inline-flex shrink-0 cursor-pointer items-center rounded-full border p-0.5 [font-family:inherit] transition-[background-color,border-color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
    :class="[
      size === 'sm' ? 'h-5 w-9' : 'h-6 w-11',
      model ? 'border-brand bg-brand' : 'border-line-strong bg-surface-2',
    ]"
    @click="model = !model"
  >
    <span
      aria-hidden="true"
      class="block rounded-full bg-surface shadow-card transition-transform duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)]"
      :class="[
        size === 'sm' ? 'size-4' : 'size-5',
        model ? (size === 'sm' ? 'translate-x-4' : 'translate-x-5') : 'translate-x-0',
      ]"
    />
  </button>
</template>
