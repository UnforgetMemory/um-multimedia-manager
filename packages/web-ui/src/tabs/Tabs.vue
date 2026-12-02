<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export interface TabItem {
  value: string;
  label: string;
}
</script>

<script setup lang="ts">
/**
 * 标签页原语（WAI-ARIA Tabs，自动激活）：`tablist` + `tab` + `tabpanel` 三件套。
 * 视觉用**下划线式**指示器（2px 品牌线），与胶囊形状的 `UiNav` 明确区分：
 * Nav = 顶层视图导航（`aria-current`），Tabs = 同一页面内的内容分区（`aria-selected`）。
 *
 * 指示器是单条绝对定位元素：切换时在标签间滑动（宽度/位移同时过渡），
 * 不再靠每个标签各自的 border 硬切。测量用 offsetLeft/offsetTop，支持换行布局。
 *
 * 键盘：←/→ 循环、Home/End 首尾；roving tabindex（整组只占一个 Tab 位）。
 * `activation` 两种 WAI-ARIA 模式：
 *  - `auto`（默认）：方向键**直接激活**（标签少、内容轻时最顺手）；
 *  - `manual`：方向键**只移焦点**，Enter/Space 才激活（标签多、内容重/有请求时避免"路过即加载"）。
 * 面板 `v-show` 保留 DOM（消费方探针/表单状态不因切组丢失）。
 */
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useMeasuredElement } from '../composables/use-measured-element';

const model = defineModel<string>({ default: '' });

const props = withDefaults(
  defineProps<{
    items: TabItem[];
    label: string;
    size?: 'sm' | 'md';
    /** auto = 方向键直接激活；manual = 方向键只移焦点，Enter/Space 激活。 */
    activation?: 'auto' | 'manual';
  }>(),
  { size: 'md', activation: 'auto' },
);

const uid = useId();
const tablist = ref<HTMLElement | null>(null);
const indicator = ref({ x: 0, y: 0, width: 0, ready: false });

const activeIndex = computed(() => {
  const index = props.items.findIndex((item) => item.value === model.value);
  return index >= 0 ? index : 0;
});

/** manual 模式下"焦点所在标签"，决定唯一的 Tab 位；auto 模式下恒等于选中项。 */
const focusIndex = ref(0);
watch(activeIndex, (index) => {
  focusIndex.value = index;
});

const tabStopIndex = computed(() =>
  props.activation === 'manual' ? focusIndex.value : activeIndex.value,
);

const tabId = (index: number): string => `${uid}-tab-${index}`;
const panelId = (index: number): string => `${uid}-panel-${index}`;

/** 指示器几何：取当前标签相对 tablist 的偏移，y 对齐标签底部（压住 1px 分隔线）。 */
function measure(): void {
  const list = tablist.value;
  const active = list?.querySelectorAll<HTMLElement>('[role="tab"]')[activeIndex.value];
  if (!list || !active) return;
  // 包含块是 padding box：tablist 只有底边框，left/top 无需扣减，但要兼容换行。
  const listRect = list.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  indicator.value = {
    x: activeRect.left - listRect.left,
    y: activeRect.top - listRect.top + activeRect.height - 1,
    width: activeRect.width,
    ready: true,
  };
}

useMeasuredElement(() => tablist.value, measure, {
  watchSources: () => [activeIndex.value, props.items.length],
});

function focusTab(index: number): void {
  focusIndex.value = index;
  void nextTick(() => {
    tablist.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  });
}

/** 激活（点击 / 方向键 auto 模式）：改 model 并确保焦点落在该标签上。 */
function select(index: number): void {
  const item = props.items[index];
  if (!item) return;
  model.value = item.value;
  focusTab(index);
}

/** 点击：manual/auto 都要把 Tab 位跟到手点的标签上。 */
function onTabClick(index: number): void {
  const item = props.items[index];
  if (!item) return;
  model.value = item.value;
  focusIndex.value = index;
}

function onKeydown(event: KeyboardEvent): void {
  const count = props.items.length;
  if (count === 0) return;
  const current =
    props.activation === 'manual'
      ? Math.min(Math.max(focusIndex.value, 0), count - 1)
      : activeIndex.value;
  let next: number;
  if (event.key === 'ArrowLeft') next = (current - 1 + count) % count;
  else if (event.key === 'ArrowRight') next = (current + 1) % count;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else return;
  event.preventDefault();
  if (props.activation === 'manual') focusTab(next);
  else select(next);
}

const tabClass = computed(() => [
  'relative cursor-pointer border-0 bg-transparent [font-family:inherit]',
  'transition-[color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)]',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
  props.size === 'sm' ? 'px-2.5 py-1.5 text-ui-small' : 'px-3 py-2 text-ui-body-sm',
]);
</script>

<template>
  <div class="[font-family:inherit]">
    <div
      ref="tablist"
      role="tablist"
      :aria-label="label"
      class="relative flex flex-wrap items-center gap-1 border-b border-line"
      @keydown="onKeydown"
    >
      <button
        v-for="(item, index) in items"
        :id="tabId(index)"
        :key="item.value"
        type="button"
        role="tab"
        :aria-selected="item.value === model ? 'true' : 'false'"
        :aria-controls="panelId(index)"
        :tabindex="index === tabStopIndex ? 0 : -1"
        :class="[
          tabClass,
          item.value === model ? 'font-semibold text-ink' : 'text-muted hover:text-ink',
        ]"
        @click="onTabClick(index)"
      >
        {{ item.label }}
      </button>
      <span
        aria-hidden="true"
        class="pointer-events-none absolute top-0 left-0 h-[2px] rounded-full bg-brand transition-[transform,width,opacity] duration-[var(--ui-dur-base)] ease-[var(--ui-ease-emphasized)]"
        :style="{
          width: `${indicator.width}px`,
          transform: `translate(${indicator.x}px, ${indicator.y}px)`,
          opacity: indicator.ready ? 1 : 0,
        }"
      />
    </div>

    <div
      v-for="(item, index) in items"
      v-show="item.value === model"
      :id="panelId(index)"
      :key="item.value"
      role="tabpanel"
      :aria-labelledby="tabId(index)"
      tabindex="0"
      class="pt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <slot :name="`panel-${item.value}`" />
    </div>
  </div>
</template>
