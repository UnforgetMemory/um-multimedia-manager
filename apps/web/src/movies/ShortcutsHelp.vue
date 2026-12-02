<script setup lang="ts">
/**
 * 快捷键帮助（`?` 打开）：自包含按钮 + UiDialog，便于放在电影视图头部而不撑大 MoviesView。
 * 浮层（任意 dialog / 详情抽屉）打开时 `?` 让位，避免叠层。
 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from '../i18n';
import { UiButton, UiDialog, UiKbd, UiTooltip } from '@umm/web-ui';
import { isShortcutsHelpShortcut } from './shortcuts';

const { t } = useI18n();
const open = ref(false);

/** 关闭并归还焦点：对话框由快捷键打开时触发元素不是按钮，必须显式还给「?」入口。 */
function closeHelp(): void {
  open.value = false;
  // 必须等 overlay deactivate 完成（它会先把焦点还给打开前的 activeElement=body），
  // 否则会被「焦点归还」覆盖；nextTick 后显式还给「?」入口。
  void nextTick(() => {
    document.querySelector<HTMLElement>('[data-shortcuts-help]')?.focus();
  });
}

const SHORTCUTS = [
  { key: '/', label: 'mv.shortcuts.focusSearch' },
  { key: 'n', label: 'mv.shortcuts.newMovie' },
  { key: '?', label: 'mv.shortcuts.help' },
  { key: 'Esc', label: 'mv.shortcuts.closeLayer' },
] as const;

function isOverlayOpen(): boolean {
  return (
    document.querySelector('[role="dialog"]') !== null ||
    document.querySelector('.mv-drawer') !== null
  );
}

function onKeydown(event: KeyboardEvent): void {
  if (!isShortcutsHelpShortcut(event)) return;
  if (isOverlayOpen()) return;
  event.preventDefault();
  open.value = true;
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <UiTooltip :label="t('mv.shortcuts.openHint')">
    <UiButton
      variant="ghost"
      aria-keyshortcuts="?"
      data-shortcuts-help
      :aria-label="t('mv.shortcuts.openHint')"
      @click="open = true"
    >
      ?
    </UiButton>
  </UiTooltip>
  <UiDialog
    :open="open"
    :title="t('mv.shortcuts.title')"
    :description="t('mv.shortcuts.description')"
    @close="closeHelp"
  >
    <dl class="m-0 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-ui-body">
      <template v-for="item in SHORTCUTS" :key="item.key">
        <dt class="m-0">
          <UiKbd>{{ item.key }}</UiKbd>
        </dt>
        <dd class="m-0 text-ink-soft">{{ t(item.label) }}</dd>
      </template>
    </dl>
    <div class="mt-4 flex justify-end">
      <UiButton variant="secondary" @click="closeHelp">{{ t('mv.shortcuts.close') }}</UiButton>
    </div>
  </UiDialog>
</template>
