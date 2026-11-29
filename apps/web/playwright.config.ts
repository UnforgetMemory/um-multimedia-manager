import { defineConfig } from '@playwright/test';

/**
 * apps/web 的端到端测试（无扩展依赖：真 server + vite preview 构建产物 + chromium）。
 * 用例自带 server/preview 子进程与临时库，见 tests/e2e/。
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  reporter: [['line']],
  // UI 语言按浏览器语言检测；用例断言中文文案 ⇒ 钉 zh-CN（语言切换用例自行覆盖）
  use: { headless: true, locale: 'zh-CN' },
});
