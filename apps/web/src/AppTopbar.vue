<script setup lang="ts">
/**
 * 应用顶栏（壳层 chrome）：应用名 + 视图导航 + 健康徽章 + 语言/主题选择。
 *
 * 从 App.vue 抽出：App 同时承载「记录镜像」视图编排，已顶到 600 行尺寸门禁；
 * 顶栏是纯展示 + 受控 props/emits，抽出来不影响状态归属（view/locale/theme 仍由 App 持有）。
 */
import { computed } from 'vue';
import { useI18n } from './i18n';
import type { HealthResponse } from '@umm/contracts/api';
import { UiBadge, UiNav, UiSelect } from '@umm/web-ui';
import type { NavItem } from '@umm/web-ui';
import { LOCALES, type WebLocale } from './locales';
import type { ThemePref } from './theme';

const props = defineProps<{
  view: string;
  navItems: NavItem[];
  health: HealthResponse | null;
  /** 当前语言（选项值已收窄到 WebLocale，见 ADR-041 轻量 i18n 运行时）。 */
  locale: string;
  themePref: ThemePref;
}>();

const emit = defineEmits<{
  'update:view': [value: string];
  'update:locale': [value: WebLocale];
  'update:theme': [value: ThemePref];
}>();

const { t } = useI18n();

const LOCALE_OPTIONS: Array<{ value: WebLocale; label: string }> = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en', label: 'English' },
];

const THEME_OPTIONS: Array<{ value: ThemePref; labelKey: string }> = [
  { value: 'auto', labelKey: 'theme.auto' },
  { value: 'light', labelKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark' },
];

const localeOptions = computed(() => LOCALE_OPTIONS.map((option) => ({ ...option })));
const themeOptions = computed(() =>
  THEME_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
);

/** 运行时兜底：只接受已知语言（脏 DOM 值不进入状态）。 */
function onLocaleChange(raw: string): void {
  const next: WebLocale = (LOCALES as readonly string[]).includes(raw)
    ? (raw as WebLocale)
    : (props.locale as WebLocale);
  emit('update:locale', next);
}

function onThemeChange(raw: string): void {
  const next =
    (['auto', 'light', 'dark'] as const).find((value) => value === raw) ?? props.themePref;
  emit('update:theme', next);
}
</script>

<template>
  <header class="topbar">
    <h1>{{ t('app.title') }}</h1>
    <UiNav
      :model-value="view"
      :items="navItems"
      item-data-key="view"
      :label="t('nav.label')"
      @update:model-value="emit('update:view', $event)"
    />
    <span class="spacer" style="flex: 1"></span>
    <UiBadge class="topbar-health" :tone="health ? 'success' : 'danger'">
      {{ health ? t('health.online', { version: health.schemaVersion }) : t('health.offline') }}
    </UiBadge>
    <div class="topbar-controls">
      <div class="lang-picker" data-picker="locale">
        <span class="lang-picker-label">{{ t('lang.label') }}</span>
        <span class="lang-picker-select">
          <UiSelect
            input-id="pref-locale"
            :model-value="locale"
            :options="localeOptions"
            :aria-label="t('lang.label')"
            @update:model-value="onLocaleChange"
          />
        </span>
      </div>
      <div class="lang-picker" data-picker="theme">
        <span class="lang-picker-label">{{ t('theme.label') }}</span>
        <span class="lang-picker-select">
          <UiSelect
            input-id="pref-theme"
            :model-value="themePref"
            :options="themeOptions"
            :aria-label="t('theme.label')"
            @update:model-value="onThemeChange"
          />
        </span>
      </div>
    </div>
  </header>
</template>
