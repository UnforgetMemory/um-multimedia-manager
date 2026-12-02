<script lang="ts">
/**
 * 列与行的公开类型：消费方用它标注自己的 columns/rows（此前只能内联重复声明）。
 */
export interface TableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  width?: string;
  nowrap?: boolean;
  mono?: boolean;
  /** 该列渲染为行表头（`<th scope="row">`），读屏在单元格间移动时能播报行上下文。 */
  rowHeader?: boolean;
}

export type TableRow = Record<string, unknown>;
</script>

<script setup lang="ts">
/**
 * 数据表格原语：原生 `<table>` 语义 + token 化表头/行/空态/横向滚动。
 * 数值列（评分/计数）：`align: 'right'` —— 表头与单元格一起右对齐并启用 `tabular-nums`，
 * 数字位对齐才好纵向比对（只右对齐表头、数据仍左对齐是最常见的半实现）。
 * 行可点击：保留表格语义，**不加** `role="button"`；行用 **roving tabindex**（整表一个 Tab 位，
 * ↑/↓/Home/End 在行间移动、Enter 触发 `row-click`）——50 行表格若每行都是 Tab 位，
 * 键盘用户要按 50 次才能到分页。
 * loading 只在无数据时占位（有数据则保留旧行并给 tbody 标 aria-busy），避免刷新闪空。
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useMeasuredElement } from '../composables/use-measured-element';

const props = withDefaults(
  defineProps<{
    columns: TableColumn[];
    rows: TableRow[];
    rowKey: string;
    selectedKey?: string;
    emptyText?: string;
    loadingText?: string;
    loading?: boolean;
    /** 加载态骨架行数（>0 时用与数据行同高的骨架行代替单行文案，避免整表塌陷跳动）。 */
    loadingRows?: number;
    ariaLabel?: string;
    /** 窄屏横向溢出时，滚动区（tabindex=0）的可访问名称。 */
    scrollHint?: string;
  }>(),
  {
    selectedKey: undefined,
    emptyText: 'No data',
    loadingText: 'Loading…',
    loading: false,
    loadingRows: 0,
    ariaLabel: '',
    scrollHint: 'Scrollable table',
  },
);

const emit = defineEmits<{ 'row-click': [row: TableRow] }>();

/** roving tabindex 的当前行；数据变化时钳制到合法范围。 */
const focusIndex = ref(0);
const tbody = ref<HTMLElement | null>(null);

watch(
  () => props.rows.length,
  (length: number) => {
    focusIndex.value = Math.max(0, Math.min(focusIndex.value, length - 1));
  },
);

/** 行内键盘：↑/↓/Home/End 移动焦点，Enter 打开；空格留给页面滚动。 */
function onRowKeydown(event: KeyboardEvent, index: number): void {
  const count = props.rows.length;
  if (count === 0) return;
  let next = index;
  if (event.key === 'ArrowDown') next = Math.min(index + 1, count - 1);
  else if (event.key === 'ArrowUp') next = Math.max(index - 1, 0);
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  else if (event.key === 'Enter') {
    const row = props.rows[index];
    if (row) emit('row-click', row);
    return;
  } else return;
  event.preventDefault();
  focusIndex.value = next;
  void nextTick(() => {
    tbody.value?.querySelectorAll<HTMLElement>('tr')[next]?.focus();
  });
}

/** 横向滚动容器：溢出时可键盘聚焦（WCAG 2.1.1）+ 右侧渐隐提示。 */
const scroller = ref<HTMLElement | null>(null);
const scrollable = ref(false);
const atEnd = ref(false);
const contentSignature = computed(() =>
  JSON.stringify({ columns: props.columns, rows: props.rows }),
);

function measureScroll(): void {
  const el = scroller.value;
  if (!el) return;
  scrollable.value = el.scrollWidth > el.clientWidth + 1;
  atEnd.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
}

useMeasuredElement(() => scroller.value, measureScroll, {
  afterFonts: false,
  windowResize: true,
  watchSources: () => [props.rows.length, props.columns.length, contentSignature.value],
});

/** 溢出时组合「表名 + 滚动提示」；无表名时只给提示。 */
const scrollLabel = computed(() =>
  props.ariaLabel ? `${props.ariaLabel} — ${props.scrollHint}` : props.scrollHint,
);

const colCount = computed(() => props.columns.length);
const showEmpty = computed(() => !props.loading && props.rows.length === 0);
const showLoading = computed(() => props.loading && props.rows.length === 0);

function keyOf(row: TableRow): string {
  return String(row[props.rowKey] ?? '');
}

function isSelected(row: TableRow): boolean {
  return props.selectedKey !== undefined && keyOf(row) === props.selectedKey;
}

/** 默认渲染只取顶层原始值；对象/数组等嵌套值不展开，交由 `cell-<key>` 插槽处理。 */
function cellText(row: TableRow, key: string): string {
  const value = row[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}
</script>

<template>
  <div class="relative">
    <div
      ref="scroller"
      data-ui-table-scroll
      class="overflow-x-auto rounded-[var(--ui-radius-control)] border border-line bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      :tabindex="scrollable ? 0 : undefined"
      :role="scrollable ? 'region' : undefined"
      :aria-label="scrollable ? scrollLabel : undefined"
      @scroll.passive="measureScroll"
    >
      <table class="ui-table w-full border-collapse text-ui-body-sm [font-family:inherit]">
        <caption v-if="ariaLabel" class="sr-only">
          {{
            ariaLabel
          }}
        </caption>
        <thead>
          <tr>
            <th
              v-for="column in columns"
              :key="column.key"
              scope="col"
              :data-align="column.align === 'right' ? 'right' : undefined"
              class="border-b border-line bg-surface-2 px-2.5 py-2 text-ui-caption font-semibold tracking-wide text-ink-soft uppercase"
              :class="[
                column.align === 'right' ? 'text-right tabular-nums' : 'text-left',
                column.nowrap ? 'whitespace-nowrap' : '',
              ]"
              :style="column.width ? { width: column.width } : undefined"
            >
              {{ column.label }}
            </th>
          </tr>
        </thead>
        <tbody ref="tbody" :aria-busy="loading ? 'true' : undefined">
          <tr
            v-for="(row, index) in rows"
            :key="keyOf(row)"
            :tabindex="index === focusIndex ? 0 : -1"
            :aria-selected="selectedKey !== undefined ? isSelected(row) : undefined"
            class="cursor-pointer transition-[background-color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
            :class="
              isSelected(row) ? 'bg-brand-soft/50 [&>td:first-child]:shadow-row-selected' : ''
            "
            @click="emit('row-click', row)"
            @focus="focusIndex = index"
            @keydown="onRowKeydown($event, index)"
          >
            <component
              :is="column.rowHeader ? 'th' : 'td'"
              v-for="column in columns"
              :key="column.key"
              :scope="column.rowHeader ? 'row' : undefined"
              :data-align="column.align === 'right' ? 'right' : undefined"
              class="border-b border-line px-2.5 py-2 text-ink"
              :class="[
                index === rows.length - 1 ? 'border-b-0' : '',
                column.rowHeader ? 'font-normal' : '',
                column.mono ? 'font-mono text-ui-small' : '',
                column.nowrap ? 'whitespace-nowrap' : '',
                column.align === 'right' ? 'text-right tabular-nums' : 'text-left',
              ]"
            >
              <slot :name="`cell-${column.key}`" :row="row">{{ cellText(row, column.key) }}</slot>
            </component>
          </tr>
          <template v-if="showLoading">
            <!-- 骨架行：高度与数据行一致。内容高按 caption 角色行高派生（含 badge 的边框/内距），
                 避免固定 20px 在角色行高调整后与真实行差 1px（ADR-103）。 -->
            <tr
              v-for="index in loadingRows > 0 ? loadingRows : 0"
              :key="`loading-${index}`"
              aria-hidden="true"
            >
              <td :colspan="colCount" class="border-b border-line px-2.5 py-2">
                <span
                  class="block h-[calc(1.4*var(--ui-font-size-caption)+6px)] animate-pulse rounded bg-line/70 motion-reduce:animate-none"
                  :style="{ width: `${38 + ((index * 17) % 52)}%` }"
                />
              </td>
            </tr>
            <tr v-if="loadingRows === 0">
              <td :colspan="colCount" class="px-2.5 py-6 text-center text-muted">
                {{ loadingText }}
              </td>
            </tr>
            <tr v-else>
              <td :colspan="colCount" class="sr-only">
                <span role="status">{{ loadingText }}</span>
              </td>
            </tr>
          </template>
          <tr v-else-if="showEmpty">
            <td :colspan="colCount" class="px-2.5 py-6 text-center text-muted">
              <slot name="empty">{{ emptyText }}</slot>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <span
      v-if="scrollable && !atEnd"
      data-ui-table-scroll-fade
      aria-hidden="true"
      class="pointer-events-none absolute inset-y-0 right-0 w-8 rounded-r-[var(--ui-radius-control)] bg-gradient-to-l from-[var(--ui-surface)] to-transparent"
    />
  </div>
</template>
