<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}
</script>

<script setup lang="ts">
/**
 * 下拉选择原语（select-only combobox）：自绘弹层，替代原生 `<select>`。
 *
 * 为什么自绘：原生弹层由操作系统渲染，圆角/悬停/选中勾/开合动画全部不可控，
 * 且不同平台外观不一致——这是「下拉菜单风格不统一」的根因。
 *
 * 交互契约（WAI-ARIA combobox + listbox）：
 * - 触发器常驻焦点，弹层内用 `aria-activedescendant` 标活动项（不移动 DOM 焦点）；
 * - ↑/↓ 循环移动（跳过 disabled）、Home/End 首尾、Enter/Space 选中、Esc 关闭、Tab 关闭；
 * - 可打印字符做 500ms 内的 type-ahead（循环查找，前缀匹配）；
 * - 点击外部关闭；滚动/缩放时重新定位；空间不足自动向上翻转。
 *
 * 视觉：与 UiButton/UiInput 同高（--ui-control-md）、同描边、同焦点环；
 * 弹层用 --ui-radius-popover + --ui-shadow-popover，开合动画只走 --ui-dur-*。
 */
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { pushOverlayLayer } from '../composables/use-overlay';
import UiIcon from '../icon/Icon.vue';

const model = defineModel<string>({ default: '' });

const props = withDefaults(
  defineProps<{
    options: SelectOption[];
    ariaLabel?: string;
    inputId?: string;
    shape?: 'pill' | 'box';
    disabled?: boolean;
    invalid?: boolean;
    placeholder?: string;
    emptyText?: string;
  }>(),
  {
    ariaLabel: '',
    inputId: '',
    shape: 'box',
    disabled: false,
    invalid: false,
    placeholder: '',
    emptyText: '—',
  },
);

const uid = useId();
const triggerId = computed(() => props.inputId || `${uid}-trigger`);
const listboxId = `${uid}-listbox`;
const optionId = (index: number): string => `${uid}-option-${index}`;

const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const panel = ref<HTMLElement | null>(null);

const open = ref(false);
const activeIndex = ref(-1);
const flipUp = ref(false);
const panelStyle = ref<Record<string, string>>({});
let releaseLayer: (() => void) | null = null;

const selectedIndex = computed(() => props.options.findIndex((item) => item.value === model.value));
const selectedLabel = computed(() => props.options[selectedIndex.value]?.label ?? '');
const showPlaceholder = computed(() => selectedLabel.value === '' && props.placeholder !== '');

/** 首个/末个可选项；全部 disabled 时返回 -1。 */
function edgeIndex(direction: 1 | -1): number {
  const list = direction === 1 ? props.options : [...props.options].reverse();
  const index = list.findIndex((item) => !item.disabled);
  if (index < 0) return -1;
  return direction === 1 ? index : props.options.length - 1 - index;
}

function isEnabled(index: number): boolean {
  const option = props.options[index];
  return option !== undefined && !option.disabled;
}

/** 从当前位置按方向找下一个可选项（循环，不跨越全部 disabled 的死循环）。 */
function moveActive(delta: 1 | -1): void {
  const count = props.options.length;
  if (count === 0) return;
  let index = activeIndex.value;
  for (let step = 0; step < count; step += 1) {
    index = (index + delta + count) % count;
    if (isEnabled(index)) {
      activeIndex.value = index;
      scrollActiveIntoView();
      return;
    }
  }
}

function setActive(index: number): void {
  if (!isEnabled(index)) return;
  activeIndex.value = index;
  scrollActiveIntoView();
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    const node = globalThis.document?.getElementById(optionId(activeIndex.value));
    node?.scrollIntoView({ block: 'nearest' });
  });
}

/** 依据触发器矩形与视口剩余空间定位；空间不足向上翻转，右侧溢出向左收。 */
function positionPanel(): void {
  const anchor = trigger.value;
  const popup = panel.value;
  if (!anchor || !popup) return;
  const rect = anchor.getBoundingClientRect();
  const gap = 6;
  const viewportW = globalThis.innerWidth;
  const viewportH = globalThis.innerHeight;
  // 宽度：至少与触发器同宽（表单里视觉对齐），内容更宽时按内容放宽，上限 360 或视口宽度。
  // 窄触发器（如「全部」筛选药丸）也要有菜单的最小呼吸宽度，否则弹层会缩成一条窄签。
  const minPanelWidth = Math.min(Math.max(rect.width, 200), viewportW - 16);
  const maxWidth = Math.min(Math.max(rect.width, 360), viewportW - 16);
  const width = Math.min(Math.max(minPanelWidth, popup.scrollWidth + 12), maxWidth);
  const spaceBelow = viewportH - rect.bottom - gap - 8;
  const spaceAbove = rect.top - gap - 8;
  const up = spaceBelow < Math.min(popup.scrollHeight, 240) && spaceAbove > spaceBelow;
  const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
  const maxHeight = Math.max(120, up ? spaceAbove : spaceBelow);
  flipUp.value = up;
  panelStyle.value = {
    left: `${left}px`,
    minWidth: `${Math.min(minPanelWidth, width)}px`,
    maxWidth: `${Math.min(width, viewportW - 16)}px`,
    maxHeight: `${maxHeight}px`,
    ...(up ? { bottom: `${viewportH - rect.top + gap}px` } : { top: `${rect.bottom + gap}px` }),
  };
}

function onViewportChange(event: Event): void {
  if (!open.value) return;
  // 弹层自身滚动不触发重定位，否则列表滚动会被反复重置。
  const target = event.target;
  if (target instanceof Node && panel.value?.contains(target)) return;
  // 触发器滚出视口：弹层失去锚点，继续开着只会变成贴在屏幕边缘的一列选项 ⇒ 直接收起。
  const rect = trigger.value?.getBoundingClientRect();
  if (
    !rect ||
    rect.bottom < 0 ||
    rect.top > globalThis.innerHeight ||
    rect.right < 0 ||
    rect.left > globalThis.innerWidth
  ) {
    closeMenu();
    return;
  }
  positionPanel();
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) return;
  if (root.value?.contains(target) || panel.value?.contains(target)) return;
  closeMenu();
}

function bindGlobalListeners(): void {
  globalThis.document?.addEventListener('pointerdown', onPointerDown, true);
  globalThis.addEventListener('resize', onViewportChange);
  globalThis.addEventListener('scroll', onViewportChange, true);
}

function unbindGlobalListeners(): void {
  globalThis.document?.removeEventListener('pointerdown', onPointerDown, true);
  globalThis.removeEventListener('resize', onViewportChange);
  globalThis.removeEventListener('scroll', onViewportChange, true);
}

function openMenu(): void {
  if (props.disabled || open.value) return;
  // 清掉上一次的定位/宽高：先按内容自然尺寸渲染（定位固定但不可见），再测量、再落位。
  panelStyle.value = {};
  open.value = true;
  bindGlobalListeners();
  // 入浮层栈：对话框内打开下拉时，Escape 先关下拉，而不是连对话框一起关。
  releaseLayer = pushOverlayLayer((event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeMenu(true);
  });
  const initial = selectedIndex.value >= 0 ? selectedIndex.value : edgeIndex(1);
  activeIndex.value = isEnabled(initial) ? initial : edgeIndex(1);
  void nextTick(() => {
    positionPanel();
    scrollActiveIntoView();
  });
}

function closeMenu(focusTrigger = false): void {
  if (!open.value) return;
  open.value = false;
  releaseLayer?.();
  releaseLayer = null;
  unbindGlobalListeners();
  if (focusTrigger) void nextTick(() => trigger.value?.focus());
}

function choose(index: number): void {
  const option = props.options[index];
  if (!option || option.disabled) return;
  model.value = option.value;
  closeMenu(true);
}

function commitActive(): void {
  if (activeIndex.value >= 0) choose(activeIndex.value);
}

/** type-ahead：500ms 内连续字符累积，前缀匹配下一个可选项。 */
let typed = '';
let typedAt = 0;
function typeAhead(event: KeyboardEvent): void {
  if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return;
  const now = Date.now();
  typed = now - typedAt > 500 ? event.key : typed + event.key;
  typedAt = now;
  const needle = typed.toLowerCase();
  const count = props.options.length;
  const start = activeIndex.value < 0 ? 0 : activeIndex.value + 1;
  for (let step = 0; step < count; step += 1) {
    const index = (start + step) % count;
    const option = props.options[index];
    if (option && !option.disabled && option.label.toLowerCase().startsWith(needle)) {
      event.preventDefault();
      setActive(index);
      return;
    }
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (props.disabled) return;
  if (!open.value) {
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === ' '
    ) {
      event.preventDefault();
      openMenu();
    }
    return;
  }
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault();
      moveActive(1);
      break;
    case 'ArrowUp':
      event.preventDefault();
      moveActive(-1);
      break;
    case 'Home':
      event.preventDefault();
      setActive(edgeIndex(1));
      break;
    case 'End':
      event.preventDefault();
      setActive(edgeIndex(-1));
      break;
    case 'Enter':
    case ' ':
      event.preventDefault();
      commitActive();
      break;
    case 'Escape':
      event.preventDefault();
      closeMenu(true);
      break;
    case 'Tab':
      closeMenu();
      break;
    default:
      typeAhead(event);
  }
}

/** 外部改写 options（如语言切换）后，活动项可能越界，收回到合法范围。 */
watch(
  () => props.options,
  () => {
    if (!open.value) return;
    if (!isEnabled(activeIndex.value)) activeIndex.value = edgeIndex(1);
  },
);

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) closeMenu();
  },
);

onBeforeUnmount(() => {
  releaseLayer?.();
  releaseLayer = null;
  unbindGlobalListeners();
});

const triggerClass = computed(() => [
  'flex w-full cursor-pointer items-center justify-between gap-2 border bg-surface pl-3 text-left text-ui-body-sm text-ink [font-family:inherit]',
  'transition-[border-color,background-color,box-shadow,color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)]',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
  'h-[var(--ui-control-md)]',
  props.shape === 'pill' ? 'rounded-full pr-2.5' : 'rounded-[var(--ui-radius-control)] pr-2.5',
  props.disabled
    ? 'cursor-not-allowed border-line bg-surface-2 text-muted opacity-60'
    : props.invalid
      ? 'border-danger bg-danger-soft/30 hover:border-danger hover:bg-danger-soft/50 focus-visible:border-danger focus-visible:outline-danger'
      : 'border-control-line hover:border-brand/60 focus-visible:border-brand',
]);

const chevronClass = computed(() => [
  'pointer-events-none size-3 shrink-0 text-ink-soft',
  'transition-transform duration-[var(--ui-dur-base)] ease-[var(--ui-ease-standard)]',
  open.value ? 'rotate-180' : '',
]);

/**
 * 行态优先级：选中 > 键盘活动 > 普通。
 *
 * 选中行同时是键盘活动项时必须还能看出「活动」——否则用 ↑/↓ 经过当前值时
 * 没有任何视觉反馈。选中态用 brand-soft 底 + 品牌字 + 加粗（非颜色单指示），
 * 活动叠加一层 1px inset 品牌描边（不改变布局，也不与焦点环冲突）。
 */
function optionClass(option: SelectOption, index: number): string {
  if (option.disabled) return 'cursor-not-allowed text-muted opacity-50';
  const isSelected = option.value === model.value;
  const isActive = index === activeIndex.value;
  if (isSelected) {
    return [
      'bg-brand-soft text-brand font-semibold',
      isActive ? 'shadow-[inset_0_0_0_1px_var(--ui-brand)]' : '',
    ].join(' ');
  }
  return isActive ? 'bg-surface-2 text-ink' : 'text-ink-soft';
}
</script>

<template>
  <span ref="root" class="relative block w-full">
    <button
      :id="triggerId"
      ref="trigger"
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? listboxId : undefined"
      :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
      :aria-label="ariaLabel || undefined"
      :aria-invalid="invalid || undefined"
      :disabled="disabled"
      :class="[triggerClass, open && !invalid ? 'border-brand' : '']"
      @click="open ? closeMenu(true) : openMenu()"
      @keydown="onKeydown"
    >
      <span class="min-w-0 flex-1 truncate" :class="showPlaceholder ? 'text-muted' : ''">
        {{ showPlaceholder ? placeholder : selectedLabel }}
      </span>
      <UiIcon :class="chevronClass" name="chevron-down" :size="16" />
    </button>

    <Teleport to="body">
      <Transition name="ui-select">
        <div
          v-if="open"
          ref="panel"
          :id="listboxId"
          role="listbox"
          :aria-labelledby="triggerId"
          :style="panelStyle"
          class="ui-select-panel fixed z-[var(--ui-z-popover)] flex flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-[var(--ui-radius-popover)] border border-line bg-surface p-1.5 shadow-popover"
          :class="flipUp ? 'origin-bottom' : 'origin-top'"
        >
          <div
            v-for="(option, index) in options"
            :id="optionId(index)"
            :key="option.value"
            role="option"
            :aria-selected="option.value === model ? 'true' : 'false'"
            :aria-disabled="option.disabled || undefined"
            class="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-[10px] px-3 py-1.5 text-ui-body-sm transition-[background-color,color] duration-[var(--ui-dur-fast)]"
            :class="optionClass(option, index)"
            @mousemove="index !== activeIndex && setActive(index)"
            @click="choose(index)"
          >
            <span class="truncate">{{ option.label }}</span>
            <UiIcon v-if="option.value === model" class="text-brand" name="check" :size="16" />
          </div>
          <div v-if="options.length === 0" class="px-2.5 py-2 text-center text-ui-small text-muted">
            {{ emptyText }}
          </div>
        </div>
      </Transition>
    </Teleport>
  </span>
</template>
