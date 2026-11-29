import { test, firefox, webkit, type Browser } from '@playwright/test';
import { seed, seedBulk, smoke, smokeInteractions, smokeBulkUndo } from './cross-browser-helpers';
import os from 'node:os';
import path from 'node:path';
import { cleanupDb, freePort, killTree, startServer, waitHttp } from './harness';

/**
 * 跨引擎冒烟（Firefox / WebKit）：库的样式大量使用现代 CSS
 * （`color-mix(in oklab)`、`backdrop-filter`、`dvh`、`-webkit-line-clamp`、grid/teleport 定位），
 * Chromium 全绿不代表另外两个引擎不破。
 *
 * 策略：
 * - 每个引擎跑同一套「渲染 → 抽屉 → 对话框焦点陷阱 → 深色令牌」冒烟；
 * - **引擎未安装时 skip**（CI 默认只装 chromium；装了就自动进入验证）；
 * - 失败信息带上引擎名，便于定位是哪一层不兼容。
 */
interface Engine {
  name: string;
  launch: () => Promise<Browser>;
}

const ENGINES: Engine[] = [
  { name: 'firefox', launch: () => firefox.launch() },
  { name: 'webkit', launch: () => webkit.launch() },
];

for (const engine of ENGINES) {
  test.describe(`跨引擎冒烟：${engine.name}`, () => {
    test(`${engine.name}：渲染 / 抽屉 / 焦点陷阱 / 深色令牌`, async () => {
      const serverPort = await freePort();
      const dbPath = path.join(os.tmpdir(), `umm-web-xb-${engine.name}-${Date.now()}.sqlite`);
      const server = startServer(serverPort, dbPath);
      const base = `http://127.0.0.1:${serverPort}`;
      let browser: Browser | null = null;
      try {
        await waitHttp(`${base}/health`, 30_000);
        await seed(base);
        try {
          browser = await engine.launch();
        } catch {
          test.skip(true, `${engine.name} 浏览器未安装（本机/CI 只装了 chromium）`);
          return;
        }
        const context = await browser.newContext({ locale: 'zh-CN' });
        const page = await context.newPage();
        process.env.CROSS_BROWSER_BASE = base;
        await smoke(page);
        await smokeInteractions(page);
        await context.close();
      } finally {
        await browser?.close().catch(() => {});
        killTree(server);
        cleanupDb(dbPath);
        delete process.env.CROSS_BROWSER_BASE;
      }
    });

    test(`${engine.name}：大批量撤销进度 toast（分批 + sticky + 完成关闭）`, async () => {
      const serverPort = await freePort();
      const dbPath = path.join(os.tmpdir(), `umm-web-xb-bulk-${engine.name}-${Date.now()}.sqlite`);
      const server = startServer(serverPort, dbPath);
      const base = `http://127.0.0.1:${serverPort}`;
      let browser: Browser | null = null;
      try {
        await waitHttp(`${base}/health`, 30_000);
        await seedBulk(base);
        try {
          browser = await engine.launch();
        } catch {
          test.skip(true, `${engine.name} 浏览器未安装（本机/CI 只装了 chromium）`);
          return;
        }
        const context = await browser.newContext({ locale: 'zh-CN' });
        const page = await context.newPage();
        process.env.CROSS_BROWSER_BASE = base;
        await smokeBulkUndo(page);
        await context.close();
      } finally {
        await browser?.close().catch(() => {});
        killTree(server);
        cleanupDb(dbPath);
        delete process.env.CROSS_BROWSER_BASE;
      }
    });
  });
}
