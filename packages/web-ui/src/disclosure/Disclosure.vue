<script setup lang="ts">
/** Accessible single-panel disclosure. The panel stays mounted so its id and content remain stable. */
import { useId } from 'vue';
import UiIcon from '../icon/Icon.vue';

const open = defineModel<boolean>({ default: false });

const props = withDefaults(
  defineProps<{
    /** Visible trigger text and its accessible name. */
    label: string;
    disabled?: boolean;
    /** `card`：整块用面板表面 + 描边包住（区块级折叠面板的既有形态）。 */
    variant?: 'plain' | 'card';
    triggerClass?: string;
    contentClass?: string;
  }>(),
  { disabled: false, variant: 'plain', triggerClass: '', contentClass: '' },
);

const panelId = `${useId()}-panel`;
</script>

<template>
  <div
    class="ui-disclosure"
    :class="
      props.variant === 'card'
        ? 'rounded-[var(--ui-radius-panel)] border border-line bg-surface'
        : ''
    "
  >
    <button
      type="button"
      :disabled="props.disabled"
      :aria-expanded="open"
      :aria-controls="panelId"
      :class="[
        'flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--ui-radius-control)] border-0 bg-transparent text-left font-semibold text-ink [font-family:inherit]',
        props.variant === 'card' ? 'px-5 py-4 text-ui-title' : 'px-4 py-3 text-ui-body',
        'transition-[background-color,color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] hover:bg-surface-2',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50',
        props.triggerClass,
      ]"
      @click="open = !open"
    >
      <span>{{ props.label }}</span>
      <UiIcon
        name="chevron-down"
        :size="16"
        :class="[
          'shrink-0 text-ink-soft transition-transform duration-[var(--ui-dur-base)] ease-[var(--ui-ease-standard)]',
          open ? 'rotate-180' : '',
        ]"
      />
    </button>
    <div
      :id="panelId"
      class="ui-disclosure-panel"
      :data-open="open ? 'true' : 'false'"
      :aria-hidden="open ? undefined : 'true'"
      :inert="!open"
    >
      <div class="ui-disclosure-panel-inner" :class="props.contentClass">
        <slot />
      </div>
    </div>
  </div>
</template>
