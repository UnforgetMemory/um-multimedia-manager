<script setup lang="ts">
/**
 * 表单字段壳：label + 控件插槽 + 提示/错误文案，统一间距与 aria 关联。
 * 错误文案走 `--ui-danger-ink` 语义令牌（`text-red-600` 在深色主题下仅 3.70:1，不达标）。
 *
 * 无障碍自动接线：挂载/更新后把 hint/error 的 id 注入控件（`aria-describedby`），
 * 有 error 时补 `aria-invalid="true"`。控件按 `forId` 定位，缺省取字段内第一个表单控件；
 * 已有 `aria-describedby` 会合并而不是覆盖。消费方无需手动绑定。
 */
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    label?: string;
    forId?: string;
    hint?: string;
    error?: string;
  }>(),
  { label: '', forId: '', hint: '', error: '' },
);

const uid = useId();
const root = ref<HTMLElement | null>(null);
const hintId = `${uid}-hint`;
const errorId = `${uid}-error`;

const descriptionIds = computed(() => {
  if (props.error) return [errorId];
  if (props.hint) return [hintId];
  return [];
});

const CONTROL_SELECTOR = 'input, textarea, select, [role="slider"], [role="textbox"]';

function resolveControl(): HTMLElement | null {
  if (props.forId) {
    const byId = globalThis.document?.getElementById(props.forId);
    if (byId) return byId;
  }
  return root.value?.querySelector<HTMLElement>(CONTROL_SELECTOR) ?? null;
}

/** 记录本组件注入过的 id，切换 hint↔error 时先摘掉旧的，避免悬空引用。 */
const injected = new Set<string>();

function syncAria(): void {
  const control = resolveControl();
  if (!control) return;
  const next = descriptionIds.value;
  const existing = (control.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((id) => id.length > 0 && !injected.has(id) && !next.includes(id));
  injected.clear();
  next.forEach((id) => injected.add(id));
  const merged = [...existing, ...next];
  if (merged.length > 0) control.setAttribute('aria-describedby', merged.join(' '));
  else control.removeAttribute('aria-describedby');

  if (props.error) control.setAttribute('aria-invalid', 'true');
  else control.removeAttribute('aria-invalid');
}

watch(() => [props.error, props.hint, props.forId], syncAria, { flush: 'post' });

onMounted(syncAria);

onBeforeUnmount(() => {
  const control = resolveControl();
  if (!control) return;
  const remaining = (control.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((id) => id.length > 0 && !injected.has(id));
  injected.clear();
  if (remaining.length > 0) control.setAttribute('aria-describedby', remaining.join(' '));
  else control.removeAttribute('aria-describedby');
  control.removeAttribute('aria-invalid');
});
</script>

<template>
  <div ref="root" class="mb-3 flex flex-col gap-1.5">
    <label
      v-if="label"
      :for="forId || undefined"
      class="text-ui-small font-semibold text-ink-soft"
      >{{ label }}</label
    >
    <slot />
    <p v-if="error" :id="errorId" class="m-0 text-ui-small text-danger-ink" role="alert">
      {{ error }}
    </p>
    <p v-else-if="hint" :id="hintId" class="m-0 text-ui-small text-muted">{{ hint }}</p>
  </div>
</template>
