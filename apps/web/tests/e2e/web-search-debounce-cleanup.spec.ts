/**
 * 搜索防抖的卸载清理（e2e）：输入后立刻切走，不得残留请求。
 *
 * 真实缺陷：内联防抖只在「下一次输入」时 clearTimeout；`App.vue` 用 `v-if/v-else`
 * 切视图会真正卸载 MoviesView → 输入后立刻切 tab，250ms 后定时器仍触发
 * `loadEntries()`，对已卸载组件发一次无用请求。
 */
import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

test.describe('搜索防抖的卸载清理', () => {
  test('输入后立刻切到记录镜像：防抖窗口过去后不再发列表请求', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      // 记录切换后发生的 /api/media 列表请求
      const listRequests: string[] = [];
      page.on('request', (request) => {
        const url = request.url();
        if (request.method() === 'GET' && url.includes('/api/media?')) listRequests.push(url);
      });

      // 打开筛选面板输入关键词（触发 250ms 防抖），不等它生效就切走
      await page.locator('[data-filter-trigger]').click();
      const panel = page.getByRole('dialog');
      await expect(panel).toBeVisible();
      const search = panel.locator('input[type="search"]');
      await expect(search).toBeVisible();
      await search.fill('星际');
      await page.keyboard.press('Escape');
      // 立刻切到「记录镜像」→ MoviesView 被卸载
      await page.locator('button[data-view="records"]').click();

      const before = listRequests.length;
      // 跨过防抖窗口（250ms）再多留余量
      await page.waitForTimeout(1200);
      expect(
        listRequests.length,
        `卸载后不应再发列表请求（实际新增 ${listRequests.length - before} 个：${listRequests.slice(before).join(', ')}）`,
      ).toBe(before);
    } finally {
      teardown(booted);
    }
  });
});
