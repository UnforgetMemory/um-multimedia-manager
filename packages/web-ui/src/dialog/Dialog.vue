<script setup lang="ts">
/**
 * 对话框原语：Teleport 到 body + 焦点陷阱 + Escape 关闭 + 遮罩点击关闭。
 * 动效对称：入场遮罩淡入 + 面板上浮，退场按同一路径回收（Vue Transition 承载，
 * v-if 不再瞬间销毁）；时长/曲线取 --ui-dur-* / --ui-ease-*。
 * 面板对插槽里的原生 `<button>` / `<a>` 兜底一层品牌焦点环（不依赖调用方是否用 UiButton）。
 * `description` 会把一段说明接进 `aria-describedby`：读屏打开时先播标题再播用途说明。
 */
import { computed, ref, useId } from 'vue';
import { focusableElements, useOverlay } from '../composables/use-overlay';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    label?: string;
    width?: 'sm' | 'md';
    panelClass?: string;
    /** 面板用途说明：渲染在标题下，并接进 aria-describedby（读屏会播报）。 */
    description?: string;
    /** 关闭闸门：返回 false 阻止关闭（Escape/遮罩同源）。 */
    beforeClose?: () => boolean;
    /**
     * 初始焦点：'panel'（默认，焦点落面板本身）| 'first'（落到第一个可聚焦元素）。
     * 危险确认框用 'first'：DOM 顺序保证首个可聚焦元素是安全侧按钮。
     */
    initialFocus?: 'panel' | 'first';
  }>(),
  {
    title: '',
    label: '',
    width: 'sm',
    panelClass: '',
    description: '',
    beforeClose: undefined,
    initialFocus: 'panel',
  },
);

const emit = defineEmits<{ close: [] }>();

const panel = ref<HTMLElement | null>(null);
const titleId = useId();
const descriptionId = useId();
/** 初始焦点解析：'first' 时取面板内第一个可聚焦元素（无则回退面板）。 */
function resolveInitialFocus(): HTMLElement | null {
  if (props.initialFocus !== 'first') return null;
  const root = panel.value;
  return root ? (focusableElements(root)[0] ?? null) : null;
}

const { requestClose } = useOverlay(
  computed(() => props.open),
  () => emit('close'),
  panel,
  () => props.beforeClose?.() ?? true,
  resolveInitialFocus,
);
</script>

<template>
  <Teleport to="body">
    <Transition name="ui-dialog">
      <div v-if="open" class="fixed inset-0 z-[var(--ui-z-dialog)] grid place-items-center p-3">
        <div
          class="ui-dialog-scrim ui-overlay-scrim absolute inset-0 bg-[var(--ui-scrim)]"
          @click="requestClose"
        />
        <div
          ref="panel"
          role="dialog"
          aria-modal="true"
          :data-width="width"
          :aria-labelledby="title ? titleId : undefined"
          :aria-label="title ? undefined : label || undefined"
          :aria-describedby="description ? descriptionId : undefined"
          tabindex="-1"
          class="ui-dialog-panel ui-overlay-panel relative max-h-[calc(100dvh-1.5rem)] w-full overflow-y-auto rounded-[var(--ui-radius-panel)] border border-line bg-surface p-5 shadow-overlay outline-none"
          :class="[width === 'sm' ? 'max-w-md' : 'max-w-2xl', panelClass]"
        >
          <!-- 标题默认渲染 title prop；消费方可用 #title 插槽组合图标/富文本（aria-labelledby 仍指向该 h2）。 -->
          <h2
            v-if="title || $slots.title"
            :id="titleId"
            class="m-0 font-display text-ui-title-lg"
            :class="description ? 'mb-2' : 'mb-4'"
          >
            <slot name="title">{{ title }}</slot>
          </h2>
          <p v-if="description" :id="descriptionId" class="m-0 mb-4 text-ui-small text-muted">
            {{ description }}
          </p>
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
