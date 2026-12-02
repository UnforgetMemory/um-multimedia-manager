/**
 * X138 — 注入层「样式就绪」延迟（ADR-089）：给 ADR-086 记的「晚 ~1 帧」一个数字。
 *
 * 背景：ADR-086 把 45 个 CSS chunk 迁出 bundle 改成按需 `fetch`，风险是
 * 「壳已显示、页面样式未到」的一帧空窗。ADR-088 只测了「取哪几个 chunk」，没测「多久到」。
 *
 * 这条 spec 用**测试侧时钟**量三段（不依赖页面内 `performance.mark`：
 * content script 在隔离世界，标记不进页面时间线）：
 *   t0：`page.goto` 开始
 *   t1：第一个 `douban-css/*.css` 响应的到达时刻（网络层事件）
 *   t2：影子根里的 `<style>` 真的带上 `--umm-page-scale`（页面级 CSS 已注入）
 *
 * 断言只钉**上界**（本地扩展资源，实测远小于阈值），并把真实数字打出来供 ADR/回归对比。
 */

import { expect, test } from './fixtures/extension-harness';
import { openDoubanFixturePage } from './fixtures/douban-crawl-fixtures';

const DETAIL_URL = 'https://movie.douban.com/subject/1292052/';
const SHELL = 'umm-detail-mask';

/** 上界（毫秒）：本地资源读取，留足 CI 抖动余量；实测值见断言消息。 */
const CSS_READY_BUDGET_MS = 1_500;
const LAST_CHUNK_BUDGET_MS = 1_500;

test('X138 注入层样式就绪延迟：首个/最后一个 CSS chunk 与注入完成都在预算内', async ({
  extContext,
}) => {
  const cssResponses: Array<{ url: string; at: number }> = [];
  extContext.on('response', (response) => {
    const url = response.url();
    if (!url.includes('douban-css/')) return;
    cssResponses.push({ url: url.split('douban-css/')[1] ?? url, at: Date.now() });
  });

  const startedAt = Date.now();
  const page = await openDoubanFixturePage(
    extContext,
    { host: 'movie.douban.com', match: /^\/subject\/\d+\/?$/, fixture: 'detail-movie' },
    DETAIL_URL,
    { shell: SHELL },
  );

  /*
   * 等页面级样式真的注入：mount-app 把 compose 结果写进 `style[data-umm-page-css]`
   * （不是影子根里的第一个 <style>，那是 SHADOW_CSS 壳样式）。
   * base.css 定义了 --umm-page-scale，用它作为「页面 CSS 已就位」的判据。
   */
  await page.waitForFunction(
    (id) => {
      const host = document.getElementById(id);
      const style = host?.shadowRoot?.querySelector('style[data-umm-page-css]');
      return Boolean(style && (style.textContent ?? '').includes('--umm-page-scale'));
    },
    SHELL,
    { timeout: 30_000 },
  );
  const stylesReadyAt = Date.now();

  const firstChunk = cssResponses.at(0);
  const lastChunk = cssResponses.at(-1);
  expect(firstChunk, '必须观察到至少一个 CSS chunk 响应').toBeDefined();

  const firstMs = (firstChunk?.at ?? startedAt) - startedAt;
  const lastMs = (lastChunk?.at ?? startedAt) - startedAt;
  const stylesMs = stylesReadyAt - startedAt;

  expect(
    firstMs,
    `首个 CSS chunk ${firstChunk?.url} 到达 ${firstMs}ms（预算 ${CSS_READY_BUDGET_MS}ms）`,
  ).toBeLessThanOrEqual(CSS_READY_BUDGET_MS);
  expect(
    lastMs,
    `最后一个 CSS chunk ${lastChunk?.url} 到达 ${lastMs}ms（预算 ${LAST_CHUNK_BUDGET_MS}ms）`,
  ).toBeLessThanOrEqual(LAST_CHUNK_BUDGET_MS);
  /*
   * 真正衡量「CSS 交付成本」的是**窗口**（最后一个 chunk − 第一个 chunk），
   * 而不是距离 goto 的绝对毫秒数（那主要被导航与内容脚本启动占据）。
   * 一帧 ≈16.7ms；这里给 100ms 余量，仍远小于任何会被人眼察觉得到的闪烁阈值。
   */
  const deliveryWindowMs = lastMs - firstMs;
  expect(
    deliveryWindowMs,
    `8 个 chunk 的交付窗口 ${deliveryWindowMs}ms（首个 ${firstMs}ms / 最后 ${lastMs}ms）`,
  ).toBeLessThanOrEqual(100);

  // 样式就绪不应晚于「最后一 chunk + 一帧量级」：这里用固定宽松上界，避免把慢 CI 判死
  expect(stylesMs, `页面级样式注入完成于 ${stylesMs}ms`).toBeLessThanOrEqual(
    LAST_CHUNK_BUDGET_MS + 1_000,
  );
  console.log(
    `X138 实测：首个 chunk ${firstMs}ms · 最后 chunk ${lastMs}ms · 交付窗口 ${deliveryWindowMs}ms · 样式就绪 ${stylesMs}ms ` +
      `（共 ${cssResponses.length} 个 chunk：${cssResponses.map((r) => r.url).join(', ')}）`,
  );

  await page.close();
});
