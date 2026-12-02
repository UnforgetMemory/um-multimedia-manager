/**
 * X137 — Douban 注入层的页宽阶梯（ADR-082）。
 *
 * 背景：注入层的容器宽度此前是**每页自己写死**的（960 / 1200 / 1400 / 1600 共 19 处），
 * 而 1920 / 2560 / 3200 三档只调网格列数、**不调容器宽度**。结果在 4K 上：
 * 列数从 4 列涨到 7 列，画布却还是 1200px —— 卡片被挤窄，等于「档位上了，画布没上」。
 *
 * 本轮用一个 `--umm-page-scale`（1 / 1.13 / 1.27 / 1.4）派生三种语义宽度，
 * 把 19 处字面量收进 base.css。这条 spec 读**计算值**验证三档真的生效：
 * 同一页在 1440 / 2000 / 3300 三个视口下，容器的 computed `max-width` 必须按比例上移。
 */

import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures/extension-harness';
import { openDoubanFixturePage } from './fixtures/douban-crawl-fixtures';

const DETAIL_URL = 'https://movie.douban.com/subject/1292052/';
/** 详情页 overlay 的宿主 id（`pages/detail/config.ts` 的 `overlayId`）。 */
const SHELL = 'umm-detail-mask';

/** 视口 → 期望的 `.umm-detail-root` 计算宽度（base 1200 × scale）。 */
const TIERS = [
  { width: 1440, height: 900, expected: 1200, name: '第一档（<1920）' },
  { width: 2000, height: 1000, expected: 1356, name: '第二档（1920–2559）：1200×1.13' },
  { width: 3300, height: 1400, expected: 1680, name: '第四档（≥3200）：1200×1.4' },
] as const;

const openDetail = (ctx: BrowserContext): Promise<Page> =>
  openDoubanFixturePage(
    ctx,
    { host: 'movie.douban.com', match: /^\/subject\/\d+\/?$/, fixture: 'detail-movie' },
    DETAIL_URL,
    { shell: SHELL },
  );

test('X137 注入层页宽阶梯：容器宽度随 1920/3200 三档上移（读计算值）', async ({ extContext }) => {
  /** 收集本用例里请求过的注入层 CSS chunk（ADR-088 的懒加载证据）。 */
  const requestedCssChunks: string[] = [];
  extContext.on('request', (request) => {
    if (request.url().includes('douban-css/')) requestedCssChunks.push(request.url());
  });
  const page = await openDetail(extContext);
  await page.locator(`#${SHELL}`).waitFor({ state: 'attached', timeout: 30_000 });

  for (const tier of TIERS) {
    await page.setViewportSize({ width: tier.width, height: tier.height });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
        ),
    );

    const metrics = await page.evaluate((id) => {
      const host = document.getElementById(id);
      const root = host?.shadowRoot?.querySelector<HTMLElement>('.umm-detail-root') ?? null;
      const scale = host
        ? getComputedStyle(host).getPropertyValue('--umm-page-scale').trim()
        : null;
      return {
        hasRoot: root !== null,
        pageScale: scale,
        maxWidth: root ? getComputedStyle(root).maxWidth : null,
        width: root ? Math.round(root.getBoundingClientRect().width) : null,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    }, SHELL);

    expect(metrics.hasRoot, `${tier.name}：overlay 必须挂出 .umm-detail-root`).toBe(true);
    // 1) scale 令牌命中该档（证明三档媒体查询真的生效）
    expect(metrics.pageScale, `${tier.name} 必须读到 --umm-page-scale`).toBeTruthy();
    expect(
      Number.parseFloat(metrics.pageScale ?? '0'),
      `${tier.name} 的 --umm-page-scale`,
    ).toBeCloseTo(tier.expected / 1200, 2);
    // 2) 容器真的消费了令牌（computed 值，不是源码字符串）
    expect(metrics.maxWidth, `${tier.name} 的容器 computed max-width`).toBe(`${tier.expected}px`);
    // 3) 实际宽度不超过视口（阶梯不能把页面撑出横向滚动）
    if (metrics.width !== null) {
      expect(metrics.width, `${tier.name} 的容器实际宽度`).toBeLessThanOrEqual(
        Math.min(tier.expected, tier.width),
      );
    }
    expect(metrics.overflowX, `${tier.name} 不得横向溢出`).toBe(false);
  }

  /*
   * ADR-088：懒加载必须**真的懒**。
   * css-assets 里登记了 45 个 chunk；若哪天有人把整个登记表预取，页面依旧「看起来正常」——
   * 只有请求计数能揭穿。详情页 preset = 6 个共享块 + detail + interest。
   *
   * 取数用 context 级网络事件：content script 对 chrome-extension:// 的 fetch
   * **不会**进页面的 Resource Timing（实测 getEntriesByType('resource') 为空）。
   */
  const chunkRequests = requestedCssChunks.map((name) => name.split('douban-css/')[1]);
  expect(
    chunkRequests.length,
    `详情页只应取当前预设的 chunk，实取：${chunkRequests.join(', ')}`,
  ).toBeLessThanOrEqual(10);
  expect(chunkRequests, '共享块 base 必须在其中').toContain('base.css');
  expect(chunkRequests, '不应把 45 个 chunk 全量预取').not.toContain('photos.css');

  await page.close();
});
