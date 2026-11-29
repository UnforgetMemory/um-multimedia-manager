<script setup lang="ts">
import { computed, nextTick, onMounted, watch } from 'vue';
import { useRouter, useRoute, RouterView } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { useThemeStore } from '@/store/theme';
import { useAppStore } from '@/store/app';
import { useLocaleSync } from '@/feature/composables/use-locale-sync';
import ConfirmDialog from '@/feature/ConfirmDialog.vue';
import ToastContainer from '@/feature/ToastContainer.vue';
import { ArrowUpRight } from '@/libraries/ui/icons';
import { UiNav } from '@umm/web-ui';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();

useThemeStore();
useLocaleSync();

const appStore = useAppStore();
const { appVersion } = storeToRefs(appStore);

/** 项目链接（显示在 options 底部 footer）：GitHub 仓库 + Ko-fi 赞助入口。 */
const GITHUB_URL = 'https://github.com/UnforgetMemory/um-multimedia-manager';
const KOFI_URL = 'https://ko-fi.com/unforgetmemory';

const tabs = computed(() => [
  { id: 'overview', label: t('nav.overview') as string, route: '/overview' },
  { id: 'rating', label: t('nav.rating') as string, route: '/rating' },
  { id: 'linked', label: t('nav.linked') as string, route: '/linked' },
  { id: 'sync', label: t('nav.sync') as string, route: '/sync' },
  { id: 'appearance', label: t('nav.appearance') as string, route: '/appearance' },
  { id: 'settings', label: t('nav.settings') as string, route: '/settings' },
]);

const navItems = computed(() => tabs.value.map((tab) => ({ value: tab.id, label: tab.label })));

const currentTab = computed(() => {
  const name = route.name as string;
  return tabs.value.find((tab) => tab.id === name)?.id || 'overview';
});

/**
 * 底部灵动岛是横向滚动容器：窄屏时把当前 tab 滚到可见区域中部。
 * 用 rect 计算（不要用 offsetLeft——岛是 `left-1/2 + -translate-x-1/2` 居中
 * 定位，offsetLeft 会带上居中偏移，导致滚动位置偏移）。
 */
function scrollActiveNavIntoView(): void {
  const nav = document.querySelector('nav[aria-label]');
  const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
  const scroller = nav?.parentElement;
  if (!nav || !active || !scroller) return;
  if (scroller.scrollWidth <= scroller.clientWidth + 1) return;
  const navRect = scroller.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const target =
    scroller.scrollLeft +
    (activeRect.left - navRect.left) -
    (scroller.clientWidth - activeRect.width) / 2;
  scroller.scrollLeft = Math.max(0, Math.min(target, scroller.scrollWidth - scroller.clientWidth));
}

onMounted(() => void nextTick(scrollActiveNavIntoView));
watch(currentTab, () => void nextTick(scrollActiveNavIntoView));

function onNavChange(value: string): void {
  const tab = tabs.value.find((item) => item.id === value);
  if (tab) router.push(tab.route);
}
</script>

<template vapor>
  <!--
    布局：内容区 + 底部品牌/版本/链接 footer + 底部悬浮「灵动岛」导航。
    底部预留 pb-28 给固定导航岛，避免遮挡 footer 与页面最后一行内容。
  -->
  <div class="flex min-h-screen flex-col bg-page text-ink">
    <main
      class="mx-auto w-full max-w-[1920px] flex-1 px-6 pt-6 max-sm:px-3 max-sm:pt-4 6xl:max-w-[2240px] 6xl:px-10 7xl:max-w-[2560px] 7xl:px-12 8xl:max-w-[2880px] 8xl:px-16"
    >
      <!-- KeepAlive：切 tab 后回来保留表单输入与内部滚动（避免「正常的交互丢失」）。 -->
      <RouterView v-slot="{ Component }">
        <KeepAlive>
          <component :is="Component" />
        </KeepAlive>
      </RouterView>
    </main>

    <footer
      data-umm-footer
      class="mx-auto flex w-full max-w-[1920px] flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-6 pt-8 pb-28 text-ui-caption text-muted max-sm:px-3 max-sm:pb-24 6xl:max-w-[2240px] 6xl:px-10 7xl:max-w-[2560px] 7xl:px-12 8xl:max-w-[2880px] 8xl:px-16"
    >
      <span class="font-semibold text-ink-soft">{{ t('app.brand') }}</span>
      <span class="tabular-nums">v{{ appVersion }}</span>
      <span aria-hidden="true" class="text-line-strong">·</span>
      <a
        :href="GITHUB_URL"
        target="_blank"
        rel="noreferrer noopener"
        class="inline-flex items-center gap-1 rounded-sm text-muted underline-offset-2 transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {{ t('footer.github') }}
        <ArrowUpRight class="size-3" aria-hidden="true" />
      </a>
      <a
        :href="KOFI_URL"
        target="_blank"
        rel="noreferrer noopener"
        class="inline-flex items-center gap-1 rounded-sm text-muted underline-offset-2 transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {{ t('footer.support') }}
        <ArrowUpRight class="size-3" aria-hidden="true" />
      </a>
    </footer>

    <!-- 底部悬浮灵动岛导航：毛玻璃胶囊 + 外阴影，始终固定在视口底部。 -->
    <div
      data-umm-nav-island
      class="pointer-events-none fixed inset-x-0 bottom-4 z-[var(--ui-z-sticky)] flex justify-center px-3 max-sm:bottom-3"
    >
      <div
        class="pointer-events-auto max-w-full overflow-x-auto rounded-full border border-line bg-surface/85 p-1 shadow-overlay backdrop-blur-xl"
      >
        <UiNav
          :model-value="currentTab"
          :items="navItems"
          :label="t('common.menu')"
          @update:model-value="onNavChange"
        />
      </div>
    </div>

    <ConfirmDialog />
    <ToastContainer />
  </div>
</template>

<style scoped>
/* 灵动岛：内层 UiNav 去掉自带的描边/底色/阴影，只保留胶囊按钮；层次由外层岛承担。 */
:deep(nav[aria-label]) {
  border: 0;
  background: transparent;
  box-shadow: none;
}

/* Six options items stay in one scrollable row on narrow screens; roving stops remain in DOM. */
@media (max-width: 480px) {
  :deep([data-umm-nav-island] > div) {
    max-width: 100%;
    overflow-x: auto;
  }

  :deep(nav[aria-label]) {
    width: max-content;
    min-width: max-content;
  }

  :deep(nav[aria-label] > button) {
    min-width: max-content;
    padding-inline: 8px;
    white-space: nowrap;
  }
}
</style>
