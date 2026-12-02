<script setup lang="ts">
/**
 * 侧边抽屉原语：右侧全高面板，窄屏占满视口；焦点陷阱/Escape/滚动锁同 Dialog。
 * 动效对称：入场自右滑入 24px，退场按同一路径滑出（Transition 承载，不瞬间销毁）。
 * **appear** 让「组件挂载时 open 已为 true」也播放入场动画（详情抽屉由父级 v-if 挂载）；
 * **afterLeave** 供父级在离场动画结束后再卸载组件（否则 v-if 会直接跳过退场）。
 * 面板对插槽里的原生 `<button>` / `<a>` 兜底一层品牌焦点环（不依赖调用方是否用 UiButton）。
 */
import { computed, ref } from 'vue';
import { useOverlay } from '../composables/use-overlay';

const props = defineProps<{
  open: boolean;
  label?: string;
  panelClass?: string;
  /** 关闭闸门：返回 false 阻止关闭（Escape/遮罩同源）。 */
  beforeClose?: () => boolean;
}>();

const emit = defineEmits<{ close: []; afterLeave: [] }>();

const panel = ref<HTMLElement | null>(null);
const { requestClose } = useOverlay(
  computed(() => props.open),
  () => emit('close'),
  panel,
  () => props.beforeClose?.() ?? true,
);
</script>

<template>
  <Teleport to="body">
    <Transition name="ui-drawer" :appear="true" @after-leave="emit('afterLeave')">
      <div v-if="open" class="fixed inset-0 z-[var(--ui-z-overlay)]">
        <div
          class="ui-drawer-scrim ui-overlay-scrim absolute inset-0 bg-[var(--ui-scrim)]"
          @click="requestClose"
        />
        <aside
          ref="panel"
          role="dialog"
          aria-modal="true"
          :aria-label="label || undefined"
          tabindex="-1"
          class="ui-drawer-panel ui-overlay-panel absolute inset-y-0 right-0 w-full max-w-[560px] overflow-y-auto border-l border-line bg-surface p-5 pb-12 shadow-panel outline-none sm:p-6"
          :class="panelClass"
        >
          <slot />
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>
