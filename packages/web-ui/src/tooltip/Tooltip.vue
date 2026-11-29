<script setup lang="ts">
/**
 * UiTooltip —— 原语：hover / focus 时显示一句补充说明（iOS 风格深色气泡）。
 *
 * 平台现实（modern-web-guidance `interest-triggered-tooltips`）：原生 `interestfor` +
 * `popover="hint"` 属 Limited availability（Chrome 149+），本项目运行时基线是 Chrome 119，
 * 因此采用该指南的**降级路径**：`popover="manual"` 进 top-layer（Chrome 114+；top-layer 保证
 * 不会被抽屉/表格滚动容器裁切），由组件自己处理 interest（hover/focus）、Escape 与悬停可读取。
 *
 * 可访问性契约（刻意窄）：**触发器必须自己已有可访问名**（图标按钮的 label / 按钮文字）。
 * - 默认：tooltip 只是视觉重复（与名字相同），不写 `aria-describedby`（重复播报）；
 * - `describedby`：tooltip 是**额外信息**（如快捷键提示）→ 挂 `aria-describedby`；
 * 未实现 aria-labelledby/toggletip（当前无消费方；需要时按指南新增）。
 *
 * WCAG 1.4.13 三条均落地：Escape 可关闭且不移动焦点；指针可移入气泡（悬停 120ms 宽限）；
 * 悬停/焦点持续期间保持。
 */
import { onBeforeUnmount, onMounted, ref, useId } from 'vue';

const props = withDefaults(
  defineProps<{
    /** 气泡文案（必填；空串不显示）。 */
    label: string;
    /** 优先方位；空间不足时自动翻转。 */
    placement?: 'top' | 'bottom';
    /** hover 延迟（ms）；键盘 focus 立即显示。 */
    delay?: number;
    /** tooltip 是额外信息而非触发器名字时置 true（挂 aria-describedby）。 */
    describedby?: boolean;
  }>(),
  { placement: 'top', delay: 300, describedby: false },
);

const uid = useId();
const tooltipId = `ui-tooltip-${uid}`;
const wrap = ref<HTMLElement | null>(null);
const bubble = ref<HTMLElement | null>(null);
const open = ref(false);

const GAP = 8;
const EDGE = 8;
const HIDE_GRACE = 120;

let showTimer: number | null = null;
let hideTimer: number | null = null;
let triggerEl: HTMLElement | null = null;
let previousDescribedby: string | null = null;

function clearShowTimer(): void {
  if (showTimer !== null) {
    clearTimeout(showTimer);
    showTimer = null;
  }
}
function clearHideTimer(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}
function trigger(): HTMLElement | null {
  const wrapEl = wrap.value;
  if (!wrapEl) return null;
  return (wrapEl.firstElementChild as HTMLElement | null) ?? wrapEl;
}

function openPopover(): void {
  const el = bubble.value;
  if (!el || open.value) return;
  const showPopover = (el as HTMLElement & { showPopover?: () => void }).showPopover;
  if (typeof showPopover === 'function') {
    try {
      showPopover.call(el);
    } catch {
      return;
    }
  } else {
    // Chrome <114 兜底（本项目基线 119，正常不走到这里）
    el.style.display = 'block';
  }
  open.value = true;
  position();
}

function closePopover(): void {
  const el = bubble.value;
  if (!el || !open.value) return;
  const hidePopover = (el as HTMLElement & { hidePopover?: () => void }).hidePopover;
  if (typeof hidePopover === 'function') {
    try {
      hidePopover.call(el);
    } catch {
      // 已关闭（Escape 原生路径/外部 light dismiss）时忽略
    }
  } else {
    el.style.display = 'none';
  }
  open.value = false;
}

/** 按触发器 rect 定位：优先 placement，放不下则翻转；水平居中并夹在视口内。 */
function position(): void {
  const target = trigger();
  const el = bubble.value;
  if (!target || !el || !open.value) return;
  const anchor = target.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let placement = props.placement;
  let top = placement === 'top' ? anchor.top - box.height - GAP : anchor.bottom + GAP;
  if (placement === 'top' && top < EDGE) {
    placement = 'bottom';
    top = anchor.bottom + GAP;
  } else if (placement === 'bottom' && top + box.height > vh - EDGE) {
    placement = 'top';
    top = anchor.top - box.height - GAP;
  }
  top = Math.min(Math.max(top, EDGE), Math.max(EDGE, vh - box.height - EDGE));
  const left = Math.min(
    Math.max(anchor.left + anchor.width / 2 - box.width / 2, EDGE),
    Math.max(EDGE, vw - box.width - EDGE),
  );

  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
  el.dataset.placement = placement;
}

function show(delayMs: number): void {
  if (!props.label) return;
  clearHideTimer();
  if (open.value || showTimer !== null) return;
  showTimer = window.setTimeout(() => {
    showTimer = null;
    openPopover();
  }, delayMs);
}

function hide(immediate = false): void {
  clearShowTimer();
  clearHideTimer();
  if (immediate) {
    closePopover();
    return;
  }
  hideTimer = window.setTimeout(() => {
    hideTimer = null;
    closePopover();
  }, HIDE_GRACE);
}

function onKeydown(event: KeyboardEvent): void {
  // Escape 关闭且**不移动焦点**（WCAG 1.4.13 dismissible；focus 仍留在触发器上）
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation();
    hide(true);
  }
}

function onViewportChange(): void {
  if (open.value) position();
}

function onFocusOut(event: FocusEvent): void {
  const related = event.relatedTarget as Node | null;
  if (related && (wrap.value?.contains(related) || bubble.value?.contains(related))) return;
  hide();
}

function onPointerEnter(): void {
  show(props.delay);
}

function onPointerLeave(): void {
  hide();
}

function onFocusIn(): void {
  show(0);
}

onMounted(() => {
  const wrapEl = wrap.value;
  wrapEl?.addEventListener('pointerenter', onPointerEnter);
  wrapEl?.addEventListener('pointerleave', onPointerLeave);
  wrapEl?.addEventListener('focusin', onFocusIn);
  wrapEl?.addEventListener('focusout', onFocusOut);
  bubble.value?.addEventListener('pointerenter', clearHideTimer);
  bubble.value?.addEventListener('pointerleave', onPointerLeave);
  document.addEventListener('keydown', onKeydown, true);
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);

  triggerEl = trigger();
  if (props.describedby && triggerEl) {
    previousDescribedby = triggerEl.getAttribute('aria-describedby');
    const existing = previousDescribedby ? `${previousDescribedby} ` : '';
    triggerEl.setAttribute('aria-describedby', `${existing}${tooltipId}`);
  }
});

onBeforeUnmount(() => {
  clearShowTimer();
  clearHideTimer();
  const wrapEl = wrap.value;
  wrapEl?.removeEventListener('pointerenter', onPointerEnter);
  wrapEl?.removeEventListener('pointerleave', onPointerLeave);
  wrapEl?.removeEventListener('focusin', onFocusIn);
  wrapEl?.removeEventListener('focusout', onFocusOut);
  bubble.value?.removeEventListener('pointerenter', clearHideTimer);
  bubble.value?.removeEventListener('pointerleave', onPointerLeave);
  document.removeEventListener('keydown', onKeydown, true);
  window.removeEventListener('scroll', onViewportChange, true);
  window.removeEventListener('resize', onViewportChange);
  closePopover();
  if (props.describedby && triggerEl) {
    if (previousDescribedby) triggerEl.setAttribute('aria-describedby', previousDescribedby);
    else triggerEl.removeAttribute('aria-describedby');
  }
  triggerEl = null;
});
</script>

<template>
  <span ref="wrap" class="ui-tooltip-anchor inline-flex">
    <slot />
    <div
      ref="bubble"
      class="ui-tooltip-popover fixed m-0 max-w-72 rounded-popover bg-ink px-2.5 py-1.5 text-ui-small text-page shadow-popover font-body"
      :id="tooltipId"
      data-ui-tooltip
      popover="manual"
      role="tooltip"
    >
      {{ label }}
    </div>
  </span>
</template>
