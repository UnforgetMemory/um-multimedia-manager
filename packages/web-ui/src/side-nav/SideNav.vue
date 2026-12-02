<script lang="ts">
import type { Component } from 'vue';

/** 公开类型：消费方用它标注自己的数据（避免重复声明形状）。 */
export interface SideNavItem {
  value: string;
  label: string;
  /** 可选前置图标：消费方传入自己的图标组件（web-ui 不内置业务图标）；装饰性，aria-hidden。 */
  icon?: Component;
  /** 右侧计数；`undefined` 不渲染，`0` 照常显示。 */
  count?: number;
}
</script>

<script setup lang="ts">
/**
 * 侧边导航原语（竖向库/分组列表）：`<nav aria-label>` + `<ul>/<li>` + 按钮列表。
 *
 * 与 `UiNav`（顶栏胶囊，roving tabindex、方向键不激活）分工不同：
 * 侧栏是**长列表导航**，每一项都可 Tab 到达（读屏用户按列表逐项浏览更自然），
 * 选中项用 `aria-current="page"` 表达「当前页」。
 *
 * 视觉：行内左右两端对齐（名称 + 计数）；选中 = surface 底 + line 描边 + 加粗；
 * 悬停 = surface-2；焦点环 2px 品牌。计数用 tabular-nums 保证多行对齐。
 */

const model = defineModel<string>({ default: '' });

const props = withDefaults(
  defineProps<{
    items: SideNavItem[];
    label: string;
    emptyText?: string;
  }>(),
  { emptyText: '' },
);
</script>

<template>
  <nav :aria-label="label" class="flex flex-col gap-1 [font-family:inherit]">
    <p v-if="items.length === 0 && emptyText" class="m-0 px-2.5 py-2 text-ui-body-sm text-muted">
      {{ emptyText }}
    </p>
    <!-- 无 preflight：必须显式清掉 UA 的 disc 标记与缩进 -->
    <ul v-else class="m-0 flex list-none flex-col gap-1 p-0">
      <li v-for="item in items" :key="item.value">
        <button
          type="button"
          :aria-current="item.value === model ? 'page' : undefined"
          class="[font-family:inherit] flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--ui-radius-control)] border px-2.5 py-2 text-left text-ui-body-sm transition-[background-color,border-color,color] duration-[var(--ui-dur-fast)] ease-[var(--ui-ease-standard)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          :class="
            item.value === model
              ? 'border-line bg-surface font-semibold text-ink'
              : 'border-transparent bg-transparent text-ink-soft hover:bg-surface-2 hover:text-ink'
          "
          @click="model = item.value"
        >
          <span class="flex min-w-0 items-center gap-2">
            <component
              :is="item.icon"
              v-if="item.icon"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            <span class="min-w-0 truncate">{{ item.label }}</span>
          </span>
          <span
            v-if="item.count !== undefined"
            class="shrink-0 text-ui-small font-normal text-muted tabular-nums"
          >
            {{ item.count }}
          </span>
        </button>
      </li>
    </ul>
  </nav>
</template>
