import { expect, test } from './fixtures/extension-harness';
import { setStoredLanguage } from './fixtures/extension-harness';

/**
 * X125 — options 页「滚动与交互不丢失」回归。
 *
 * 背景：新版顶栏布局把滚动从旧的内层 `<main>` 改为文档滚动；
 * body 上残留的 `overflow: hidden` 会让长页面无法滚动（交互不可达）。
 * 本 spec 锁定：
 * 1) 长页可滚动、底部灵动岛固定、footer 存在、切 tab 回到顶部（router scrollBehavior）；
 * 2) 二次确认浮层打开时锁滚动，取消后 body overflow 与滚动位置恢复；
 * 3) 顶部导航键盘交互（roving tabindex + Enter 激活）不丢失。
 */

const optionsUrl = (id: string, tab: string): string =>
  `chrome-extension://${id}/options.html#/${tab}`;

const alt = (en: string, zh: string): RegExp => new RegExp(`${en}|${zh}`);

test.describe('options 滚动与交互保持', () => {
  test('长页可滚动 + 底部灵动岛固定 + footer 存在 + 切 tab 回顶部', async ({
    extPage,
    extensionId,
  }) => {
    await extPage.setViewportSize({ width: 1280, height: 700 });
    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'load' });
    await expect(extPage.getByText('WebDAV').first()).toBeVisible({ timeout: 30_000 });
    // WebDAV 子页是异步组件：等「保存配置」出现后再测文档高度（否则只有 Suspense 骨架）。
    await expect(extPage.getByRole('button', { name: /保存配置|Save Config/ }).first()).toBeVisible(
      { timeout: 30_000 },
    );

    const metrics = await extPage.evaluate(() => ({
      docHeight: document.documentElement.scrollHeight,
      winHeight: window.innerHeight,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
    }));
    expect(
      metrics.docHeight,
      `同步页应比视口高（否则滚动丢失）：doc=${metrics.docHeight} win=${metrics.winHeight}`,
    ).toBeGreaterThan(metrics.winHeight + 40);
    expect(metrics.bodyOverflowY, 'body 不应再被 overflow:hidden 锁死').not.toBe('hidden');

    await extPage.evaluate(() => window.scrollTo(0, 400));
    await extPage.waitForTimeout(200);
    const scrolled = await extPage.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(100);

    // 底部灵动岛：fixed 定位，滚动前后 rect 不变，且贴着视口底部
    const island = extPage.locator('[data-umm-nav-island]');
    await expect(island, '底部灵动岛应存在').toBeVisible();
    const islandBefore = await island.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        left: Math.round(r.left),
        bottomGap: Math.round(window.innerHeight - r.bottom),
      };
    });
    expect(islandBefore.bottomGap, '灵动岛应贴近视口底部').toBeLessThanOrEqual(24);
    await extPage.evaluate(() => window.scrollTo(0, 0));
    await extPage.waitForTimeout(150);
    const islandAfter = await island.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left) };
    });
    expect(islandAfter.top, '灵动岛应 fixed 不随滚动移动').toBe(islandBefore.top);
    expect(islandAfter.left).toBe(islandBefore.left);
    await expect(
      extPage.locator('[data-umm-footer]'),
      'options 底部应有品牌/版本/链接 footer',
    ).toContainText(/UMM|GitHub/);

    // 切 tab：回到顶部
    await extPage
      .locator('nav[aria-label] button', { hasText: alt('Settings', '设置') })
      .first()
      .click();
    await expect(extPage).toHaveURL(/#\/settings/);
    await extPage.waitForTimeout(400);
    expect(await extPage.evaluate(() => window.scrollY), '切 tab 后应回到顶部').toBe(0);
  });

  test('确认浮层锁滚动，取消后 body overflow 与滚动位置恢复', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 700 });
    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'load' });
    await expect(extPage.getByText('WebDAV').first()).toBeVisible({ timeout: 30_000 });

    // 保存一份 https 配置（不触网），供导入/导出「带凭证」确认使用
    await extPage.locator('input').nth(0).fill('https://webdav.e2e.test/dav/');
    await extPage.locator('input').nth(1).fill('e2e-user');
    await extPage.locator('input[type="password"]').first().fill('e2e-pass');
    await extPage
      .getByRole('button', { name: /保存配置|Save Config/ })
      .first()
      .click();
    await expect(extPage.getByText(/配置已保存|Configuration saved/).first()).toBeVisible({
      timeout: 15_000,
    });

    await extPage
      .getByRole('button', { name: /导入\/导出|Import \/ Export/ })
      .first()
      .click();
    await expect(extPage.getByRole('button', { name: /导出数据|Export Data/ }).first()).toBeVisible(
      {
        timeout: 30_000,
      },
    );
    await extPage.locator('#umm-include-webdav-creds').click({ force: true });

    // 先滚到页面下方，再打开确认浮层
    await extPage.evaluate(() => window.scrollTo(0, 260));
    await extPage.waitForTimeout(200);
    const beforeY = await extPage.evaluate(() => window.scrollY);

    await extPage
      .getByRole('button', { name: /导出数据|Export Data/ })
      .first()
      .click();
    const confirm = extPage.getByRole('dialog').first();
    await expect(confirm, '带凭证导出应弹出确认浮层').toBeVisible({ timeout: 15_000 });

    // 浮层打开期间：body 锁滚动且滚动位置不变
    const lock = await extPage.evaluate(() => ({
      overflow: document.body.style.overflow,
      y: window.scrollY,
    }));
    expect(lock.overflow, '浮层打开应锁 body 滚动').toBe('hidden');
    expect(lock.y).toBe(beforeY);
    await extPage.mouse.wheel(0, 400);
    await extPage.waitForTimeout(250);
    expect(await extPage.evaluate(() => window.scrollY), '锁定期间滚轮不应滚动页面').toBe(beforeY);

    // 取消：body overflow 恢复、滚动位置保持（不丢滚动）
    await confirm
      .getByRole('button', { name: /取消|Cancel/ })
      .first()
      .click();
    await expect(confirm).toBeHidden({ timeout: 10_000 });
    const restored = await extPage.evaluate(() => ({
      overflow: document.body.style.overflow,
      y: window.scrollY,
    }));
    expect(restored.overflow, '关闭浮层后 body 滚动锁应解除').not.toBe('hidden');
    expect(Math.abs(restored.y - beforeY), '关闭浮层后滚动位置应保留').toBeLessThanOrEqual(2);
  });

  test('顶部导航键盘：ArrowRight 移动焦点但不激活，Enter 切 tab', async ({
    extPage,
    extensionId,
  }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 800 });
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.getByText('概览').first()).toBeVisible({ timeout: 30_000 });

    const nav = extPage.getByRole('navigation').first();
    const active = nav.locator('[aria-current="page"]');
    await expect(active).toHaveText(/概览/);
    await active.focus();
    await extPage.keyboard.press('ArrowRight');

    // 方向键只移动焦点，不激活（路由不变）
    await expect(extPage).toHaveURL(/#\/overview/);
    const focused = await extPage.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    expect(focused, 'ArrowRight 后焦点应移动').toMatch(/评分|Rating/);
    await expect(active, '方向键不应改变 aria-current').toHaveText(/概览/);

    // Enter 激活当前焦点项 → 路由切换
    await extPage.keyboard.press('Enter');
    await expect(extPage).toHaveURL(/#\/rating/);
    await expect(extPage.locator('nav[aria-label] [aria-current="page"]')).toHaveText(
      /评分|Rating/,
    );
  });

  test('浏览器后退恢复离开时的滚动位置（不丢必要的滚动）', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 1280, height: 700 });
    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'load' });
    await expect(extPage.getByRole('button', { name: /保存配置|Save Config/ }).first()).toBeVisible(
      { timeout: 30_000 },
    );

    await extPage.evaluate(() => window.scrollTo(0, 180));
    await extPage.waitForTimeout(250);
    const before = await extPage.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(80);

    await extPage
      .locator('nav[aria-label] button', { hasText: alt('Settings', '设置') })
      .first()
      .click();
    await expect(extPage).toHaveURL(/#\/settings/);
    await extPage.waitForTimeout(300);

    await extPage.goBack();
    await expect(extPage).toHaveURL(/#\/sync/);
    await extPage.waitForTimeout(500);
    const restored = await extPage.evaluate(() => window.scrollY);
    expect(
      Math.abs(restored - before),
      `后退应恢复滚动：${restored} vs ${before}`,
    ).toBeLessThanOrEqual(3);
  });

  test('切 tab 后回来保留表单输入（KeepAlive 不丢交互状态）', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 800 });
    await extPage.goto(optionsUrl(extensionId, 'rating'), { waitUntil: 'load' });
    const search = extPage.locator('input[type="text"], input:not([type])').last();
    await expect(search).toBeVisible({ timeout: 30_000 });
    await search.fill('35401245');
    await expect(search).toHaveValue('35401245');

    await extPage
      .locator('nav[aria-label] button', { hasText: alt('Settings', '设置') })
      .first()
      .click();
    await expect(extPage).toHaveURL(/#\/settings/);
    await extPage.waitForTimeout(400);
    await extPage
      .locator('nav[aria-label] button', { hasText: alt('Rating', '评分') })
      .first()
      .click();
    await expect(extPage).toHaveURL(/#\/rating/);
    await extPage.waitForTimeout(400);

    const restored = extPage.locator('input[type="text"], input:not([type])').last();
    await expect(restored, '切 tab 返回后搜索输入应保留').toHaveValue('35401245');
  });
});
