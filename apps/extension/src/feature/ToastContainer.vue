<script setup lang="ts">
/**
 * SPA toast 宿主：直接挂载 @umm/web-ui 的 `UiToaster`。
 *
 * 队列/退出上限/暂停（hover/focus/浮层）/行动按钮/live-region 语义（error→alert/assertive，
 * 其余 status/polite）全部由 web-ui 统一实现；本组件的职责只剩「挂载一次 + 传入本地化的关闭
 * 按钮可访问名」。关闭按钮文案仍走 vue-i18n 三语键 `toast.closeNotification`。
 */
import { useI18n } from 'vue-i18n';
import { UiToaster } from '@umm/web-ui';

const { t } = useI18n();
</script>

<template vapor>
  <UiToaster :close-label="t('toast.closeNotification')" />
</template>
