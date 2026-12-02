/**
 * 探针启动器（ADR-075）：一次写清「起浏览器 → 开页 → 收集控制台错误 → 打开画廊」。
 *
 * 背景：ADR-067/071/072/073/074 五次拆分后，`probes/helpers/` 下有 5 个 lab，
 * 每个都重复了同一段 14 行 setup（launch / newPage / console 捕获 / goto / 等待），
 * 且视图尺寸与「等多久」散落各处。这段代码不属于任何一条断言的主题，却决定所有探针的起点——
 * 它应该只有一份。
 *
 * 本模块位于 `probes/helpers/`，因此相对仓库根的路径比探针目录多退一级。
 * **任何探针都不需要知道这件事**：\`PROBE_PATHS\` 已算好三个要用的绝对路径。
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 探针常用的三个绝对路径（仓库根相对探针目录多退一级）。 */
export const PROBE_PATHS = {
  /** `@umm/web-ui/src`：通过 Vite 的 `/@fs/` 直接加载 .vue 源码。 */
  webUi: fileURLToPath(new URL('../../../../../packages/web-ui/src', import.meta.url)),
  /** 截图目录（已 gitignore）。 */
  shots: fileURLToPath(new URL('../../../test-results/probes/', import.meta.url)),
  /** 应用地址：CI 自起服务用默认值，本地可用 UMM_WEB_URL 覆盖。 */
  appUrl: process.env.UMM_WEB_URL ?? 'http://127.0.0.1:5173/',
};

mkdirSync(PROBE_PATHS.shots, { recursive: true });

/** 控制台错误收集：探针末尾用它断言「本次没有制造噪声」。 */
function trackConsoleErrors(page) {
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
  return consoleErrors;
}

/**
 * 起一个探针页面。
 *
 * @param {object} [options]
 * @param {number} [options.width] 视口宽（默认 1200）
 * @param {number} [options.height] 视口高（默认 900）
 * @param {boolean} [options.openGallery] 是否点进「组件画廊」（默认 false）
 * @param {number} [options.settleMs] goto 之后的固定等待；点画廊时叠加在点击之后（默认 300）
 * @returns {Promise<{browser: import('playwright').Browser, page: import('playwright').Page, consoleErrors: string[]}>}
 */
export async function startProbe({
  width = 1200,
  height = 900,
  openGallery = false,
  settleMs = 300,
} = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  const consoleErrors = trackConsoleErrors(page);
  await page.goto(PROBE_PATHS.appUrl, { waitUntil: 'networkidle' });
  if (openGallery) {
    await page.getByRole('button', { name: '组件画廊' }).click();
    await page.waitForTimeout(settleMs);
  } else {
    await page.waitForTimeout(settleMs);
  }
  return { browser, page, consoleErrors };
}

/**
 * 探针收口：控制台零错误断言 → 打印汇总 → 关浏览器 → 退出码。
 *
 * 各 lab 的 `finish()` 都只是转调本函数（带上自己的断言 id）；
 * 这样「退出码只看 failures」这条规则也只有一处实现。
 */
export async function finishProbe({ browser, consoleErrors, check, reporter, id }) {
  check(consoleErrors.length === 0, id, JSON.stringify(consoleErrors.slice(0, 3)));
  reporter.finish();
  await browser.close();
  process.exit(reporter.failures.length === 0 ? 0 : 1);
}
