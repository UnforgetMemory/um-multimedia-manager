<script setup lang="ts">
/**
 * UmmStatBar — shared stat bar component for Douban pages.
 *
 * Renders stat items as a horizontal flex row: each item shows a large value
 * with a small label below. Items with a URL render as validated links that open
 * in a new tab; items without URLs remain non-interactive content.
 * Uses var(--umm-*) CSS custom properties for Shadow DOM theme compatibility.
 *
 * Props:
 * - items: StatBarItem[] — the data to display
 * - title?: string — optional group title above the grid
 *
 * StatBarItem:
 * - label: string — displayed below the value
 * - value: number | string — displayed large (numbers are toLocaleString'd)
 * - url?: string — optional safe link target (opens in a new tab)
 * - active?: boolean — optional active/highlight state
 */

import { safeHref } from '@/libraries/utils/safe-url';

export interface StatBarItem {
  label: string;
  value: number | string;
  url?: string;
  active?: boolean;
}

const props = defineProps<{
  items: StatBarItem[];
  title?: string;
}>();

function preventUnsafeNavigation(event: MouseEvent, item: StatBarItem): void {
  if (item.url && safeHref(item.url) === '#') {
    event.preventDefault();
  }
}
</script>

<template vapor>
  <div v-if="title" class="umm-statbar-title">{{ title }}</div>
  <div class="umm-statbar-grid">
    <template v-for="item in items" :key="item.label">
      <a
        v-if="item.url"
        class="umm-statbar-item"
        :class="{
          'umm-statbar-item--active': item.active,
          'umm-statbar-item--clickable': !!item.url,
        }"
        :href="safeHref(item.url)"
        target="_blank"
        rel="noopener noreferrer"
        @click="preventUnsafeNavigation($event, item)"
      >
        <span class="umm-statbar-val">{{
          typeof item.value === 'number' ? item.value.toLocaleString() : item.value
        }}</span>
        <span class="umm-statbar-lbl">{{ item.label }}</span>
      </a>
      <div v-else class="umm-statbar-item" :class="{ 'umm-statbar-item--active': item.active }">
        <span class="umm-statbar-val">{{
          typeof item.value === 'number' ? item.value.toLocaleString() : item.value
        }}</span>
        <span class="umm-statbar-lbl">{{ item.label }}</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* ===== Shared StatBar — Shadow-DOM friendly ===== */

.umm-statbar-title {
  font-size: var(--umm-font-sm, 0.85rem);
  font-weight: 600;
  color: var(--umm-text-primary);
  margin-bottom: 8px;
  white-space: nowrap;
}

.umm-statbar-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.umm-statbar-item {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 5px 12px;
  border-radius: var(--umm-radius-lg, 12px);
  background: var(--umm-bg-secondary);
  border: 1px solid var(--umm-border);
  transition:
    background-color var(--umm-dur-fast) ease,
    border-color var(--umm-dur-fast) ease,
    color var(--umm-dur-fast) ease;
  cursor: default;
  line-height: 1.4;
}

.umm-statbar-item--clickable {
  cursor: pointer;
}

.umm-statbar-item--clickable:hover {
  background: var(--umm-brand-accent-soft);
  border-color: var(--umm-brand-accent);
}

.umm-statbar-val {
  font-size: var(--umm-font-base, 0.875rem);
  font-weight: 700;
  color: var(--umm-brand-accent, #3a55ec);
  line-height: 1.2;
  transition: color var(--umm-dur-fast);
  white-space: nowrap;
}

.umm-statbar-item--active .umm-statbar-val {
  color: var(--umm-brand-accent, #3a55ec);
}

.umm-statbar-lbl {
  font-size: var(--umm-font-xs, 0.7rem);
  color: var(--umm-text-muted);
  line-height: 1.2;
  transition: color var(--umm-dur-fast);
  white-space: nowrap;
}
</style>
