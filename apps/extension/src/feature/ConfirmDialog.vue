<script setup lang="ts">
import { useConfirmStore, type ConfirmTableRow } from '@/store/confirm';
import { UiConfirmDialog } from '@umm/web-ui';

const confirmStore = useConfirmStore();
const { state } = confirmStore;

/**
 * 表格行末（风险列）的语义色调（ADR-027）：danger = 会覆盖/丢失数据；warn = 需留意。
 * 色走 web-ui 语义令牌（由 SPA 主题桥接到扩展色板），不再使用旧 orange/gray 档。
 */
function cellClass(row: ConfirmTableRow, index: number): string {
  if (index !== row.cells.length - 1) return '';
  if (row.tone === 'danger') return 'font-semibold text-danger';
  if (row.tone === 'warn') return 'text-warn-ink';
  return '';
}
</script>

<template vapor>
  <UiConfirmDialog
    :open="state.open"
    :title="state.title"
    :hint="state.description"
    :confirm-label="state.confirmText ?? '确认'"
    cancel-label="取消"
    tone="primary"
    :loading="state.loading"
    :busy-label="state.loading ? state.confirmText : ''"
    :width="state.table ? 'md' : 'sm'"
    @confirm="confirmStore.confirm"
    @cancel="state.open = false"
  >
    <!-- 标题图标：业务图标暂由消费方提供（图标策略待裁决），aria-labelledby 仍指向标题节点 -->
    <template #title>
      <span class="inline-flex items-center gap-2">
        <component :is="state.icon" class="size-5 text-brand" aria-hidden="true" />
        {{ state.title }}
      </span>
    </template>

    <div
      v-if="state.warning"
      class="mt-3 rounded-[var(--ui-radius-control)] border border-warn bg-warn-soft p-3"
    >
      <p class="m-0 text-ui-body text-warn-ink">{{ state.warning }}</p>
    </div>

    <div v-if="state.details" class="mt-3 text-ui-body whitespace-pre-line text-muted">
      {{ state.details }}
    </div>

    <!-- ADR-027：逐表预览矩阵（同步/上传/下载执行前的可见面） -->
    <div
      v-if="state.table"
      class="mt-3 max-h-80 overflow-auto rounded-[var(--ui-radius-control)] border border-line"
    >
      <table class="ui-table w-full border-collapse text-ui-body">
        <thead class="sticky top-0 bg-surface-2">
          <tr>
            <th
              v-for="(header, hi) in state.table.headers"
              :key="hi"
              class="px-2 py-2 text-left font-semibold whitespace-nowrap text-muted"
            >
              {{ header }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, ri) in state.table.rows" :key="ri" class="border-t border-line">
            <td
              v-for="(cell, ci) in row.cells"
              :key="ci"
              class="px-2 py-1.5 whitespace-nowrap text-ink-soft"
              :class="cellClass(row, ci)"
            >
              {{ cell }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </UiConfirmDialog>
</template>
