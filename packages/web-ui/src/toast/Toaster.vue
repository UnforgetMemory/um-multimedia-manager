<script setup lang="ts">
/**
 * 轻提示宿主：固定底部居中堆叠；info/success 走 role=status（礼貌），
 * warn/error 走 role=alert（打断）。必须在应用根挂载一次。
 *
 * 无障碍：**不在容器上再套 aria-live** —— 每条已自带 role=status/alert 且各自带
 * polite/assertive，容器再标一次会形成嵌套 live region，部分读屏会把同一条播报两遍。
 *
 * 进出场由 TransitionGroup 承载：新提示自下方 10px 浮入，关闭时淡出并让位，
 * 剩余项用 move 过渡平滑补位（不再瞬间跳位）。
 *
 * 与 UiAlert 同一套 tone 词汇：前置 ✕ ⚠ ℹ ✓ 形状标记（aria-hidden）——强制色模式会把
 * 颜色统一强制掉，形状是唯一可靠的严重度线索；也保证「提示条 / 轻提示」视觉语言一致。
 */
import { computed, watch } from 'vue';
import UiIcon from '../icon/Icon.vue';
import type { IconName } from '../icon/Icon.vue';
import { dismissToast, pauseToasts, resumeToasts, toasts } from './use-toast';
import type { ToastItem } from './use-toast';
import { overlayDepth } from '../composables/use-overlay';

// 模态/抽屉等浮层打开期间暂停自动关闭：用户注意力在浮层上，提示等其返回再计时。
// 用布尔边沿去重（overlay 深度 1→2→1 不能重复 pause，否则引用计数失衡、恢复不了倒计时）；
// 暂停与 hover/focus 共用同一引用计数，成对调用安全。
let pausedByOverlay = false;
watch(
  overlayDepth,
  (depth) => {
    const shouldPause = depth > 0;
    if (shouldPause === pausedByOverlay) return;
    pausedByOverlay = shouldPause;
    if (shouldPause) pauseToasts();
    else resumeToasts();
  },
  { immediate: true },
);

// 浮层打开期间 toast 被暂停（常驻），此时**本体不拦截指针**：
// 否则底部居中的提示会盖住抽屉/对话框底部的操作键（实测「保存」被 toast 挡住无法点击）；
// 行动/关闭按钮单独 pointer-events-auto，仍可撤销/重试/关闭（e2e 明确在对话框打开时点它们）。
// 高度用 .ui-toast-item 的 1.25 行高压回 token 化前的基线：1.5 行高会让三条堆叠上移、
// 重新压住抽屉底栏（media-kinds 实测）。
const overlayOpen = computed(() => overlayDepth.value > 0);

const TONE_CLASS: Record<string, string> = {
  info: 'border-line bg-surface text-ink',
  success: 'border-success/40 bg-success-soft text-success-ink',
  warn: 'border-warn/40 bg-warn-soft text-warn-ink',
  error: 'border-danger/40 bg-danger-soft text-danger-ink',
};

/** 关闭按钮的可访问名：本地化文案由消费方传入（默认英文兜底，不硬编码中文）。 */
const props = withDefaults(
  defineProps<{
    closeLabel?: string;
  }>(),
  {
    closeLabel: 'Close',
  },
);

/**
 * 执行行动按钮：先关闭该条再执行回调，保证回调里再 pushToast 不会与旧条目竞争。
 * 单次执行：退场 Transition 期间按钮仍在 DOM（position:absolute），同一帧双击会触发两次
 * —— 用 handled 集合兜住，回调（撤销/重试）绝不重复执行。
 */
const handledActions = new Set<number>();
function runAction(toast: ToastItem): void {
  if (handledActions.has(toast.id)) return;
  handledActions.add(toast.id);
  const handler = toast.onAction;
  dismissToast(toast.id);
  handler?.();
}

/** 形状不同的四态图标（与 UiAlert 同一套词汇，统一走 UiIcon）。 */
const TONE_ICON: Record<string, IconName> = {
  info: 'info',
  success: 'check',
  warn: 'warning',
  error: 'close',
};
</script>

<template>
  <TransitionGroup
    name="ui-toast"
    tag="div"
    class="ui-toasts pointer-events-none fixed inset-x-0 bottom-5 z-[var(--ui-z-toast)] flex flex-col items-center gap-2 px-4"
    @mouseenter="pauseToasts"
    @mouseleave="resumeToasts"
    @focusin="pauseToasts"
    @focusout="resumeToasts"
  >
    <div
      v-for="toast in toasts"
      :key="toast.id"
      data-toast-item
      class="ui-toast-item flex w-full max-w-md min-w-0 items-center gap-3 rounded-[var(--ui-radius-popover)] border px-3.5 py-2.5 text-ui-body-sm shadow-popover"
      :class="[TONE_CLASS[toast.tone], overlayOpen ? 'pointer-events-none' : 'pointer-events-auto']"
      :role="toast.tone === 'warn' || toast.tone === 'error' ? 'alert' : 'status'"
      :aria-live="toast.tone === 'warn' || toast.tone === 'error' ? 'assertive' : 'polite'"
      :data-tone="toast.tone"
    >
      <UiIcon :name="TONE_ICON[toast.tone] ?? 'info'" :size="14" />
      <span class="min-w-0 flex-1 leading-relaxed [overflow-wrap:anywhere]">
        <strong v-if="toast.title" class="block font-semibold">{{ toast.title }}</strong>
        <span v-if="toast.message" :class="toast.title ? 'block text-ui-small opacity-90' : ''">{{
          toast.message
        }}</span>
      </span>
      <button
        v-if="toast.actionLabel"
        type="button"
        data-toast-action
        class="pointer-events-auto shrink-0 cursor-pointer rounded-md border border-line bg-transparent px-2 py-0.5 text-ui-small font-semibold whitespace-nowrap text-current transition-[background-color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] [font-family:inherit] hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        @click="runAction(toast)"
      >
        {{ toast.actionLabel }}
      </button>
      <button
        type="button"
        class="pointer-events-auto cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 text-lg leading-none opacity-60 transition-[background-color,opacity] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] [font-family:inherit] hover:bg-ink/10 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        :aria-label="props.closeLabel"
        @click="dismissToast(toast.id)"
      >
        ×
      </button>
    </div>
  </TransitionGroup>
</template>
