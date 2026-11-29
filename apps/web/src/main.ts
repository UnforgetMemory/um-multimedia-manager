import { createApp } from 'vue';
import App from './App.vue';
import { detectLocale, loadStoredLocale } from './locales';
import { setLocale } from './i18n';
import { applyTheme, loadStoredTheme } from './theme';
import { installCrashHandlers } from './crash-handlers';
import { reportCriticalCrash } from './crash-banner';
import './tailwind.css';
import './styles.css';

// 主题在挂载前落根元素（避免首帧闪白）。偏好读取已容错（localStorage 可能抛错）。
applyTheme(loadStoredTheme());

// 语言同样在挂载前落定（ADR-041：轻量 i18n 运行时，无插件安装步骤）。
setLocale(loadStoredLocale() ?? detectLocale(navigator.language));

const app = createApp(App);

// 全局错误兜底：组件渲染期抛错不再「静默白屏」，改为展示可恢复的崩溃提示。
installCrashHandlers(app, { notify: reportCriticalCrash });

app.mount('#app');
