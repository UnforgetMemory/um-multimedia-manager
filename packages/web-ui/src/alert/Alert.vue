<script lang="ts">
/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export type AlertTone = 'error' | 'warn' | 'info' | 'success';
</script>

<script setup lang="ts">
/**
 * 行内提示条：error/warn/info/success 四态；error/warn 缺省 role=alert（打断），
 * info/success 缺省 role=status（礼貌），可用 role prop 覆盖或 role="none" 关闭播报。
 * 颜色走 --ui-* 反馈令牌（亮暗两套值），不在组件里写死调色板。
 * 每种 tone 前置一个**形状不同**的装饰符号（✕ ⚠ ℹ ✓）：强制色模式会把颜色统一强制成
 * CanvasText，只靠颜色的话四态看起来一模一样（实测）；形状是强制色下唯一可靠的区别。
 * 符号 aria-hidden（语义已由 role + 文案承担）。`#icon` 插槽可换掉前置符号（如加载态换成 spinner）。
 */
import { computed } from 'vue';
import UiIcon from '../icon/Icon.vue';
import type { IconName } from '../icon/Icon.vue';

const props = withDefaults(
  defineProps<{
    tone?: AlertTone;
    /** 显式覆盖播报角色；`none` = 不播报（视觉提示而已）。缺省按 tone 推导。 */
    role?: 'alert' | 'status' | 'none';
  }>(),
  { tone: 'info', role: undefined },
);

const TONE: Record<AlertTone, string> = {
  error: 'border-danger/40 bg-danger-soft text-danger-ink',
  warn: 'border-warn/40 bg-warn-soft text-warn-ink',
  info: 'border-line bg-surface-2 text-ink-soft',
  success: 'border-success/40 bg-success-soft text-success-ink',
};

/** 形状不同的四态图标（强制色下仍可辨；与 UiIcon 同一套几何）。 */
const TONE_ICON: Record<AlertTone, IconName> = {
  error: 'close',
  warn: 'warning',
  info: 'info',
  success: 'check',
};

/**
 * 播报礼貌度跟严重度走：error/warn 打断（alert），info/success 排队（status）。
 * 全部用 alert 会让"保存成功"这类提示打断读屏正在读的内容。
 */
const computedRole = computed(() => {
  if (props.role === 'none') return undefined;
  if (props.role) return props.role;
  return props.tone === 'error' || props.tone === 'warn' ? 'alert' : 'status';
});
</script>

<template>
  <div
    :class="[
      'flex items-start gap-2 rounded-[var(--ui-radius-control)] border px-3.5 py-2.5 text-[13px] leading-relaxed',
      TONE[tone],
    ]"
    :role="computedRole"
    :data-tone="tone"
  >
    <slot name="icon"><UiIcon :name="TONE_ICON[tone]" :size="14" class="mt-0.5" /></slot>
    <div class="min-w-0 flex-1"><slot /></div>
  </div>
</template>
