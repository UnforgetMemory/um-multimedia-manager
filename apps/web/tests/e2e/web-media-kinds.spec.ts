/**
 * Web 媒体库：类型适配（不限于 movie）。
 *
 * 默认视图从「我的媒体库」扩展为「我的媒体库」：统一 UiSegmentedControl 类型 Tab
 * （电影/剧集/音乐/图书/游戏/商品），按 kind 服务端过滤；每类条目共用同一张
 * 海报卡/详情/编辑组件（统一 @umm/web-ui）。
 */
import { test, expect } from '@playwright/test';
import {
  boot,
  closeMediaFilters,
  confirmSave,
  openMediaFilters,
  teardown,
} from './ui-probe-helpers';

const wallCards = (page: import('@playwright/test').Page) => page.locator('.mv-wall .mv-card');
const cardWith = (page: import('@playwright/test').Page, title: string) =>
  page.locator('.mv-card', { hasText: title });

async function createMedia(
  base: string,
  kind: string,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const response = await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, title, ...extra }),
  });
  expect(response.status, `POST /api/media ${kind}/${title} -> ${response.status}`).toBeLessThan(
    300,
  );
}

test.describe('媒体库类型适配', () => {
  test('类型 Tab：6 类型独立过滤（无「全部」），共用同一套卡片', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜');
      await createMedia(booted.base, 'book', '三体');
      await createMedia(booted.base, 'music', '范特西');

      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });

      const tabs = page.getByRole('group', { name: '类型' });
      await expect(tabs, '类型 Tab 应使用统一 SegmentedControl').toBeVisible();
      // 无「全部」：默认电影 Tab = 2 部种子电影
      await expect(wallCards(page)).toHaveCount(2);

      const cases: Array<{ tab: string; title: string }> = [
        { tab: '剧集', title: '黑镜' },
        { tab: '图书', title: '三体' },
        { tab: '音乐', title: '范特西' },
      ];
      for (const { tab, title } of cases) {
        await tabs.getByRole('button', { name: tab }).click();
        await expect(wallCards(page), `${tab} 应只剩 1 条`).toHaveCount(1);
        await expect(cardWith(page, title)).toBeVisible();
        await expect(cardWith(page, '星际穿越'), '其他类型不应漏出').toHaveCount(0);
      }

      await tabs.getByRole('button', { name: '电影' }).click();
      await expect(wallCards(page)).toHaveCount(2);
      await expect(cardWith(page, '星际穿越')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });

  test('响应式：320/390/768/1280 无横向溢出、类型 Tab 可达、墙列自适应', async ({ page }) => {
    const booted = await boot('movies');
    try {
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${booted.base}/`, { waitUntil: 'load' });
        await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const tabsWrap = document.querySelector<HTMLElement>('.mv-kind-tabs');
          const tabs = document.querySelector<HTMLElement>('.mv-kind-tabs [role="group"]');
          const wall = document.querySelector<HTMLElement>('.mv-wall');
          const cards = [...document.querySelectorAll<HTMLElement>('.mv-wall .mv-card')];
          const tabRect = tabs?.getBoundingClientRect() ?? null;
          return {
            overflowX: doc.scrollWidth > window.innerWidth + 1,
            tabCount: tabs?.querySelectorAll('button').length ?? 0,
            tabRight: tabRect ? Math.round(tabRect.right) : null,
            tabsScrollWidth: tabsWrap?.scrollWidth ?? 0,
            tabsClientWidth: tabsWrap?.clientWidth ?? 0,
            filtersVisible: !!document.querySelector('[data-filter-trigger]'),
            columns: wall ? getComputedStyle(wall).gridTemplateColumns.split(' ').length : 0,
            firstCardWidth: Math.round(cards[0]?.getBoundingClientRect().width ?? 0),
          };
        });
        expect(metrics.overflowX, `${width}px 不应横向溢出`).toBe(false);
        expect(metrics.tabCount, `${width}px 类型 Tab 数量`).toBe(6);
        if (metrics.tabsScrollWidth > metrics.tabsClientWidth) {
          // 窄屏 7 个 Tab 超出时，容器内部可横向滑动；页面本身不得横向溢出。
          expect(metrics.overflowX, `${width}px 类型 Tab 应容器内滚动`).toBe(false);
        } else {
          expect(metrics.tabRight, `${width}px 类型 Tab 应在视口内`).toBeLessThanOrEqual(width + 1);
        }
        expect(metrics.filtersVisible, `${width}px 筛选区可见`).toBe(true);
        expect(metrics.firstCardWidth, `${width}px 卡片宽度应自适应`).toBeGreaterThan(80);
        if (width === 320) expect(metrics.columns, '320px 应回落为 2 列').toBe(2);
        if (width === 1280) expect(metrics.columns, '1280px 应展开多列').toBeGreaterThanOrEqual(5);
      }
    } finally {
      teardown(booted);
    }
  });

  test('类型深度适配：卡片图标/详情字段显隐与时长语义按类型切换', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', { runtime: 45 });
      // 图书即使误存了 runtime，详情也不应当显示时长字段
      await createMedia(booted.base, 'book', '三体', { runtime: 300, genres: ['科幻'] });

      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      const tabs = page.getByRole('group', { name: '类型' });

      // 剧集：卡片有 tv 类型图标；详情显示「类型 剧集」「单集时长 45 分钟/集」
      await tabs.getByRole('button', { name: '剧集' }).click();
      await expect(page.locator('.mv-card[data-kind="tv"]')).toHaveCount(1);
      await expect(page.locator('.mv-card[data-kind="tv"] .poster .fallback-icon')).toBeVisible();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await expect(drawer.locator('.mv-facts')).toContainText('剧集');
      await expect(drawer.locator('.mv-facts')).toContainText('单集时长');
      await expect(drawer.locator('.mv-facts')).toContainText('45 分钟/集');
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();

      // 图书：详情显示「图书」「分类」，不显示时长（即使数据里有 runtime）
      await tabs.getByRole('button', { name: '图书' }).click();
      await page.locator('.mv-card', { hasText: '三体' }).click();
      await expect(drawer).toBeVisible();
      await expect(drawer.locator('.mv-facts')).toContainText('图书');
      await expect(drawer.locator('.mv-facts')).toContainText('分类');
      await expect(drawer.locator('.mv-facts')).not.toContainText('时长');
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
    } finally {
      teardown(booted);
    }
  });

  test('创建表单默认当前类型 Tab：图书 Tab 打开即图书', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '图书' }).click();
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('#mv-create-kind')).toHaveText('图书');
      await dialog.getByRole('button', { name: '取消' }).click();
      await expect(dialog).toBeHidden();
    } finally {
      teardown(booted);
    }
  });

  test('类型封面比例：音乐 1:1 专辑封面、电影 2:3 海报；详情大图同步', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'music', '范特西');
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      const tabs = page.getByRole('group', { name: '类型' });

      const posterRatio = async (kind: string): Promise<number> =>
        page
          .locator(`.mv-card[data-kind="${kind}"] .poster`)
          .first()
          .evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width / rect.height;
          });

      // 音乐专辑：正方形封面
      await tabs.getByRole('button', { name: '音乐' }).click();
      await expect(page.locator('.mv-card[data-kind="music"]')).toHaveCount(1);
      expect(await posterRatio('music'), '专辑封面应为 1:1').toBeGreaterThan(0.95);
      expect(await posterRatio('music'), '专辑封面应为 1:1').toBeLessThan(1.05);

      // 详情大图同样跟随类型
      await page.locator('.mv-card', { hasText: '范特西' }).click();
      const bigPosterRatio = await page.locator('.mv-drawer .big-poster').evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width / rect.height;
      });
      expect(bigPosterRatio, '详情专辑封面应为 1:1').toBeGreaterThan(0.95);
      expect(bigPosterRatio, '详情专辑封面应为 1:1').toBeLessThan(1.05);
      await page.keyboard.press('Escape');
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 电影：仍是 2:3 海报
      await tabs.getByRole('button', { name: '电影' }).click();
      expect(await posterRatio('movie'), '电影海报应为 2:3').toBeGreaterThan(0.63);
      expect(await posterRatio('movie'), '电影海报应为 2:3').toBeLessThan(0.7);
    } finally {
      teardown(booted);
    }
  });

  test('商品：三种主图比例自适应 + 买类状态词；音乐为听', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const svgCover = (width: number, height: number): string =>
        `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#e7dcc7"/></svg>`,
        )}`;
      await createMedia(booted.base, 'product', '方图商品', {
        posterUrl: svgCover(400, 400),
        status: 2,
      });
      await createMedia(booted.base, 'product', '竖图商品', {
        posterUrl: svgCover(300, 400),
        status: 1,
      });
      await createMedia(booted.base, 'product', '横图商品', {
        posterUrl: svgCover(400, 300),
        status: 3,
      });
      await createMedia(booted.base, 'music', '范特西', { status: 2 });

      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      const tabs = page.getByRole('group', { name: '类型' });
      await expect(tabs.getByRole('button', { name: '商品' })).toBeVisible();

      await tabs.getByRole('button', { name: '商品' }).click();
      await expect(page.locator('.mv-card[data-kind="product"]')).toHaveCount(3);

      // 三种商品主图比例：等待图片加载后归类为 1:1 / 3:4 / 4:3
      await expect
        .poll(
          async () =>
            await page
              .locator('.mv-card[data-kind="product"] .poster')
              .evaluateAll((els) =>
                els
                  .map(
                    (el) =>
                      Math.round(
                        (el.getBoundingClientRect().width / el.getBoundingClientRect().height) *
                          100,
                      ) / 100,
                  )
                  .sort((a, b) => a - b),
              ),
          { message: '商品卡片应出现三种主图比例', timeout: 10_000 },
        )
        .toEqual([0.75, 1, 1.33]);

      // 修辞：商品用「买」，音乐用「听」
      const badges = await page
        .locator('.mv-card[data-kind="product"] .mv-badge[data-status]')
        .allInnerTexts();
      expect(badges.join(' '), '商品状态应为买类').toMatch(/买/);
      await tabs.getByRole('button', { name: '音乐' }).click();
      await expect(
        page.locator('.mv-card[data-kind="music"] .mv-badge[data-status]').first(),
      ).toHaveText('听过');
    } finally {
      teardown(booted);
    }
  });

  test('筛选面板：类型化题材/评分筛选与重置，商品用分类无评分门槛', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        genres: ['科幻', '悬疑'],
        rating: 9,
        status: 2,
      });
      await createMedia(booted.base, 'tv', '请回答1988', {
        genres: ['剧情', '家庭'],
        rating: 6,
        status: 3,
      });
      await createMedia(booted.base, 'product', '黄铜台灯', { genres: ['家居'], status: 2 });

      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      const tabs = page.getByRole('group', { name: '类型' });
      // 先切到剧集，再打开筛选 Modal
      await tabs.getByRole('button', { name: '剧集' }).click();
      await openMediaFilters(page);
      const panel = page.getByRole('dialog', { name: '筛选面板' });
      await expect(panel).toBeVisible();
      const genreGroup = panel.getByRole('group', { name: '题材' });
      await expect(genreGroup).toBeVisible();
      await expect(genreGroup.getByRole('button', { name: /科幻/ })).toBeVisible();
      await genreGroup.getByRole('button', { name: /剧情/ }).click();
      await expect(page.locator('.mv-card')).toHaveCount(1);
      await expect(page.locator('.mv-card', { hasText: '请回答1988' })).toBeVisible();

      const rating = panel.getByRole('combobox', { name: '评分' });
      await rating.click();
      await page.getByRole('listbox').getByRole('option', { name: '8 分以上' }).click();
      await expect(page.locator('.mv-card')).toHaveCount(0); // 剧情片 6 分不满足 ≥8
      await panel.getByRole('button', { name: '清除筛选条件' }).click();
      await expect(page.locator('.mv-card')).toHaveCount(2);

      // 商品：分类分组、无评分筛选（先关闭 modal 再切类型）
      await closeMediaFilters(page);
      await tabs.getByRole('button', { name: '商品' }).click();
      await openMediaFilters(page);
      await expect(panel.getByRole('group', { name: '分类' })).toBeVisible();
      await expect(panel.getByRole('combobox', { name: '评分' })).toHaveCount(0);
      await expect(
        panel.getByRole('group', { name: '分类' }).getByRole('button', { name: /家居/ }),
      ).toBeVisible();
    } finally {
      teardown(booted);
    }
  });

  test('剧集层级：季/集/特别篇海报墙、完成度钻取与编辑同步', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 3,
            status: 2,
            episodes: [
              { number: 1, title: '国歌', status: 2 },
              { number: 2, title: '一千五百万的价值', status: 2 },
              { number: 3, title: '你的全部历史', status: 2 },
            ],
          },
          {
            number: 2,
            title: '第二季',
            episodeCount: 3,
            status: 3,
            episodes: [
              { number: 1, title: '马上回来', status: 2 },
              { number: 2, title: '白熊', status: 0 },
              { number: 3, title: '沃尔多时刻', status: 0 },
            ],
          },
          {
            number: 3,
            title: '第三季',
            episodeCount: 3,
            status: 1,
            episodes: [
              { number: 1, title: '急转直下', status: 0 },
              { number: 2, title: '游戏测试', status: 0 },
              { number: 3, title: '闭嘴跳舞', status: 0 },
            ],
          },
          {
            number: 0,
            title: '特别篇',
            episodeCount: 3,
            episodes: [
              { number: 1, title: '白色圣诞', status: 0 },
              { number: 2, title: '卡利斯特号', status: 0 },
              { number: 3, title: '潘达斯奈基', status: 0 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      const tabs = page.getByRole('group', { name: '类型' });
      await tabs.getByRole('button', { name: '剧集' }).click();

      // 系列卡片：完成 1/3 季 + 特别篇 0/3
      const card = page.locator('.mv-card', { hasText: '黑镜' });
      await expect(card).toContainText('1/3 季');
      await expect(card).toContainText('0/3 特别篇');

      // 打开系列：季海报墙 + 特别篇海报墙
      await card.click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await expect(drawer.getByRole('heading', { name: '季与集' })).toBeVisible();
      await expect(drawer.locator('[data-season-wall] .tv-season-card')).toHaveCount(3);
      await expect(drawer.locator('[data-special-wall] .tv-season-card')).toHaveCount(1);
      await expect(drawer.locator('.tv-series-summary')).toContainText('1/3 季');
      await expect(drawer.locator('.tv-series-summary')).toContainText('0/3 特别篇');

      // 点击季 → 集海报墙；返回 → 特别篇集墙
      await drawer.locator('[data-season="1"]').click();
      await expect(drawer.locator('[data-episode-wall] .tv-episode-card')).toHaveCount(3);
      await expect(drawer.locator('[data-episode="2"]')).toContainText('一千五百万的价值');
      // 逐集标记：看过 → 取消 → 再标记，父级 props 更新后集墙仍保持当前季
      const episode = drawer.locator('[data-episode="1"]');
      await expect(episode).toContainText('看过');
      await episode.click();
      await expect(episode).toContainText('未看', { timeout: 10_000 });
      await episode.click();
      await expect(episode).toContainText('看过', { timeout: 10_000 });
      // 整季一键：取消整季标记后所有集变未看，返回季墙同步 0/3
      await drawer.locator('[data-season-watch-toggle]').click();
      await expect(drawer.locator('[data-episode="1"]')).toContainText('未看', {
        timeout: 10_000,
      });
      await expect(drawer.locator('[data-episode="3"]')).toContainText('未看');
      await drawer.locator('[data-season-back]').click();
      await expect(drawer.locator('[data-season="1"]')).toContainText('已看 0/3 集');
      await expect(drawer.locator('[data-season="1"]')).toContainText('未看');
      await drawer.locator('[data-season="1"]').click();
      await expect(drawer.locator('[data-episode-wall] .tv-episode-card')).toHaveCount(3);
      await drawer.locator('[data-season-back]').click();
      await drawer.locator('[data-special-wall] .tv-season-card').click();
      await expect(drawer.locator('[data-episode-wall] .tv-episode-card')).toHaveCount(3);
      await drawer.locator('[data-season-back]').click();

      // 编辑特别篇集数：2 集保存后，系列摘要同步为 0/2
      await drawer.getByRole('button', { name: '编辑' }).click();
      const specialRow = drawer.locator('.mv-season-row', { hasText: '特别篇' });
      await specialRow.locator('input[type="number"]').fill('2');
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(drawer.locator('.tv-series-summary')).toContainText('0/2 特别篇', {
        timeout: 10_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('逐集标记失败：乐观更新回滚到服务端状态并提示错误', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            episodeCount: 2,
            status: 2,
            episodes: [
              { number: 1, title: '国歌', status: 2 },
              { number: 2, title: '一千五百万的价值', status: 2 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.locator('[data-season="1"]').click();
      const episode = drawer.locator('[data-episode="1"]');
      await expect(episode).toContainText('看过');

      await page.route('**/api/media/*', async (route) => {
        if (route.request().method() === 'PATCH') {
          await route.abort();
          return;
        }
        await route.continue();
      });
      await episode.click();
      // 失败后必须回滚，最终仍显示服务端的「看过」
      await expect(episode).toContainText('看过', { timeout: 10_000 });
      await expect(
        page.locator('[data-toast-item]').filter({ hasText: '保存失败' }).first(),
      ).toBeVisible({ timeout: 5_000 });
      await page.unroute('**/api/media/*');
    } finally {
      teardown(booted);
    }
  });

  test('季编辑器重复季号：内联提示并保留合法值，修正后保存成功', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          { number: 1, episodeCount: 2 },
          { number: 2, episodeCount: 2 },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      const secondSeasonNumber = drawer
        .locator('.mv-season-row')
        .nth(1)
        .locator('input[type="number"]')
        .first();
      await expect(secondSeasonNumber).toHaveValue('2');
      // 输入重复季号：拒绝写入 + 内联提示，表单保持合法值
      await secondSeasonNumber.fill('1');
      await expect(drawer.locator('.mv-season-error')).toContainText('季号不能重复');
      await expect(secondSeasonNumber).toHaveValue('2');
      // 改成合法季号后提示消失，PATCH 成功
      await secondSeasonNumber.fill('3');
      await expect(drawer.locator('.mv-season-error')).toBeHidden();
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(drawer.locator('[data-season-wall]')).toContainText('第 3 季', {
        timeout: 10_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('季状态手动编辑：选择看过并保存，季墙与汇总同步', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            episodes: [
              { number: 1, status: 0 },
              { number: 2, status: 0 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      const seasonStatus = drawer.getByRole('combobox', { name: '季状态' }).first();
      await seasonStatus.click();
      await page.getByRole('option', { name: '看过' }).click();
      // 显式季状态与逐集明细冲突时给出「季状态优先」提示
      await expect(drawer.locator('.mv-season-note')).toBeVisible();
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(drawer.locator('.tv-series-summary')).toContainText('1/1 季', {
        timeout: 10_000,
      });
      await expect(drawer.locator('[data-season-wall] .tv-season-card')).toContainText('看过');
      await expect(drawer.locator('[data-season-wall] .tv-season-card')).toContainText(
        '已看 2/2 集',
      );
    } finally {
      teardown(booted);
    }
  });

  test('全部集看完：提示同步整季状态，一键标记后汇总修正', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            status: 0,
            episodes: [
              { number: 1, status: 2 },
              { number: 2, status: 2 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await expect(drawer.locator('.tv-series-summary')).toContainText('0/1 季');
      await drawer.locator('[data-season="1"]').click();
      const hint = drawer.locator('[data-season-sync-hint]');
      await expect(hint).toBeVisible();
      await expect(hint).toContainText('本季所有集已看完');
      await hint.getByRole('button', { name: '整季标记看过' }).click();
      await expect(hint).toBeHidden({ timeout: 10_000 });
      await drawer.locator('[data-season-back]').click();
      await expect(drawer.locator('[data-season-wall] .tv-season-card')).toContainText('看过');
      await expect(drawer.locator('.tv-series-summary')).toContainText('1/1 季');
    } finally {
      teardown(booted);
    }
  });
});
