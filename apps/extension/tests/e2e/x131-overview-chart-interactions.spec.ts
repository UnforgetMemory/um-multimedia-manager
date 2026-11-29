import {
  DOUBAN_STORE,
  expect,
  makeStoreRecord,
  sendRuntimeMessage,
  setStoredLanguage,
  test,
} from './fixtures/extension-harness';

/**
 * X131 — 概览图表「动效 + 交互」回归。
 *
 * 用户反馈（2026-11-19）：数据图没有动效交互，不够现代；同时要求去掉冗余读数。
 * 本规格钉住三件可观察的事，防止它们退化成"只能看不能摸"的静态图：
 *  1. 柱状图：常驻不显示数字；悬停/聚焦才浮出气泡（含数值）。
 *  2. 环形图：图例悬停把圆心读数切到该段（圆心承担读数，图例不再重复百分比）。
 *  3. 趋势图：键盘可逐日移动并实时播报；减弱动效下不放入场变换。
 */

const optionsUrl = (id: string): string => `chrome-extension://${id}/options.html#/overview`;

function isoDaysAgo(days: number): string {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

/** 播下 5 条记录：3 已看 / 1 在看 / 1 想看，评分与时间都不同（供分布与连续活跃）。 */
async function seedRecords(page: import('@playwright/test').Page): Promise<void> {
  const rows: Array<{ slug: string; status: number; rating: number; ago: number; type: string }> = [
    { slug: 'x131-a', status: 2, rating: 9, ago: 0, type: 'movie' },
    { slug: 'x131-b', status: 2, rating: 8, ago: 1, type: 'movie' },
    { slug: 'x131-c', status: 3, rating: 7, ago: 2, type: 'tv' },
    { slug: 'x131-d', status: 1, rating: 0, ago: 3, type: 'movie' },
    { slug: 'x131-e', status: 2, rating: 6, ago: 10, type: 'movie' },
  ];
  for (const row of rows) {
    const res = await sendRuntimeMessage(page, 'DB_PUT', {
      storeName: DOUBAN_STORE,
      key: `${row.type}::${row.slug}`,
      record: {
        ...makeStoreRecord(`https://movie.douban.com/subject/${row.slug}/`, row.status, row.rating),
        updatedAt: isoDaysAgo(row.ago),
        type: row.type,
        provider: 'douban',
      },
    });
    expect(res.success, `DB_PUT ${row.slug}`).toBe(true);
  }
}

async function openOverview(
  page: import('@playwright/test').Page,
  extensionId: string,
): Promise<void> {
  await page.goto(optionsUrl(extensionId), { waitUntil: 'load' });
  await expect(page.locator('[data-analytics-dashboard]')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(900); // 入场动效落定
}

async function chooseType(page: import('@playwright/test').Page, label: string): Promise<void> {
  const filter = page.getByRole('combobox', { name: '媒体类型构成' });
  await filter.click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await expect(filter).toContainText(label);
}

test.describe('概览图表：交互与动效', () => {
  test('柱状图：数字只在悬停/聚焦时出现', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await openOverview(extPage, extensionId);

    const bars = extPage.locator('[data-analytics-bars]').first();
    const column = bars.locator(':scope > div').nth(7);
    const label = await column.getAttribute('aria-label');
    expect(label, '每列自带「标签: 数值」可访问名').toMatch(/^\d+: \d+$/);

    // 常驻状态：列内文本只有轴标签（数字标签已删除）
    await expect(column.locator('[data-chart-tooltip]')).toBeHidden();
    expect((await column.innerText()).trim()).toMatch(/^\d+$/);

    await column.hover();
    const tip = column.locator('[data-chart-tooltip]');
    await expect(tip).toBeVisible();
    expect((await tip.innerText()).replace(/\s+/g, ' ')).toMatch(/\d+/);

    await extPage.mouse.move(0, 0);
    await expect(tip).toBeHidden();
  });

  test('跨过午夜后今日/昨日边界自动滚动', async ({ extContext, extensionId }) => {
    const page = await extContext.newPage();
    const clockStart = new Date();
    clockStart.setHours(12, 0, 0, 0);
    const beforeMidnight = new Date(clockStart);
    beforeMidnight.setHours(23, 59, 30, 0);
    await page.clock.install({ time: clockStart });
    await page.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await setStoredLanguage(page, 'zh-CN');

    const result = await sendRuntimeMessage(page, 'DB_PUT', {
      storeName: DOUBAN_STORE,
      key: 'movie::x131-midnight',
      record: {
        ...makeStoreRecord('https://movie.douban.com/subject/x131-midnight/', 2, 8),
        updatedAt: clockStart.toISOString(),
        type: 'movie',
        provider: 'douban',
      },
    });
    expect(result.success).toBe(true);
    await openOverview(page, extensionId);

    const comparison = page.locator('[data-daily-comparison]');
    await expect(comparison.locator('[data-day-count="today"]')).toHaveText('1');
    await expect(comparison.locator('[data-day-count="yesterday"]')).toHaveText('0');

    await page.clock.pauseAt(beforeMidnight);
    await page.clock.runFor(33_000);
    await expect(comparison.locator('[data-day-count="today"]')).toHaveText('0');
    await expect(comparison.locator('[data-day-count="yesterday"]')).toHaveText('1');
    await page.close();
  });

  test('趋势头部：显示今日、昨日条数和差值', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await openOverview(extPage, extensionId);

    const comparison = extPage.locator('[data-daily-comparison]');
    await expect(comparison.locator('[data-day-count="today"]')).toHaveText('1');
    await expect(comparison.locator('[data-day-count="yesterday"]')).toHaveText('1');
    await expect(comparison.locator('[data-day-delta]')).toHaveCount(0);

    for (let index = 0; index < 2; index += 1) {
      const result = await sendRuntimeMessage(extPage, 'DB_PUT', {
        storeName: DOUBAN_STORE,
        key: `movie::x131-today-${index}`,
        record: {
          ...makeStoreRecord(`https://movie.douban.com/subject/x131-today-${index}/`, 2, 8),
          updatedAt: isoDaysAgo(0),
          type: 'movie',
          provider: 'douban',
        },
      });
      expect(result.success).toBe(true);
    }
    await extPage.getByRole('button', { name: '刷新' }).click();
    await expect(comparison.locator('[data-day-count="today"]')).toHaveText('3');
    await expect(comparison.locator('[data-day-delta] [aria-hidden="true"]')).toHaveText('+2');

    for (let index = 0; index < 3; index += 1) {
      const result = await sendRuntimeMessage(extPage, 'DB_PUT', {
        storeName: DOUBAN_STORE,
        key: `movie::x131-yesterday-${index}`,
        record: {
          ...makeStoreRecord(`https://movie.douban.com/subject/x131-yesterday-${index}/`, 2, 8),
          updatedAt: isoDaysAgo(1),
          type: 'movie',
          provider: 'douban',
        },
      });
      expect(result.success).toBe(true);
    }
    await extPage.getByRole('button', { name: '刷新' }).click();
    await expect(comparison.locator('[data-day-count="yesterday"]')).toHaveText('4');
    await expect(comparison.locator('[data-day-delta] [aria-hidden="true"]')).toHaveText('-1');

    await chooseType(extPage, '剧集');
    await expect(comparison.locator('[data-day-count="today"]')).toHaveText('0');
    await expect(comparison.locator('[data-day-count="yesterday"]')).toHaveText('0');
    await expect(comparison.locator('[data-day-delta]')).toHaveCount(0);
  });

  test('环形图：图例悬停把圆心读数切到该段', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await openOverview(extPage, extensionId);

    await expect(extPage.locator('[data-analytics-kpi]').nth(2)).toContainText('60%');
    const donut = extPage.locator('[data-analytics-donut]').first();
    const center = donut.locator('.text-ui-title-lg').first();
    const resting = (await center.innerText()).trim();
    expect(resting, '非满占比不得四舍五入成 100%').toBe('60%');

    const buttons = donut.locator('ul button');
    await expect(buttons).toHaveCount(3); // 已看 / 在看 / 想看
    const second = buttons.nth(1);
    const secondText = (await second.innerText()).replace(/\s+/g, ' ').trim();
    await second.hover();

    const hovered = (await center.innerText()).trim();
    expect(hovered, '悬停后圆心切换为该段数值').not.toBe(resting);
    expect(secondText).toContain(hovered);

    await extPage.mouse.move(0, 0);
    await expect
      .poll(async () => (await center.innerText()).trim(), { timeout: 3000 })
      .toBe(resting);

    const typeFilter = extPage.getByRole('combobox', { name: '媒体类型构成' });
    const typeDonut = extPage.locator('[data-analytics-donut]').nth(1);
    await typeDonut.locator('ul button').first().focus();
    await extPage.keyboard.press('Enter');
    await expect(typeFilter).toContainText('电影');
    await extPage.keyboard.press('Enter');
    await expect(typeFilter).toContainText('全部');
  });

  test('媒体类型筛选：所有概览指标同步聚焦到所选类型', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await openOverview(extPage, extensionId);

    const kpi = extPage.locator('[data-analytics-kpi]').first();
    await expect(kpi).toContainText('5');
    const typeFilter = extPage.getByRole('combobox', { name: '媒体类型构成' });
    await chooseType(extPage, '电影');
    await expect(typeFilter).toContainText('电影');
    await expect(kpi).toContainText('4');
    await chooseType(extPage, '剧集');
    await expect(kpi).toContainText('1');
    await expect(extPage.locator('[data-analytics-trend] svg')).toHaveAttribute(
      'aria-label',
      /1 条记录/,
    );
  });

  test('平台 × 类型：选择矩阵单元联动筛选', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await openOverview(extPage, extensionId);

    await extPage.getByRole('button', { name: '平台分布', exact: true }).click();
    const matrixCell = extPage
      .locator('[data-platform-card] button[aria-pressed]')
      .filter({ hasText: '剧集' });
    await matrixCell.click();
    await expect(extPage.locator('[data-analytics-kpi]').first()).toContainText('1');
    await expect(extPage.locator('[data-analytics-trend] svg')).toHaveAttribute(
      'aria-label',
      /1 条记录/,
    );
  });

  test('平台排行：窄屏不横向溢出', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await extPage.setViewportSize({ width: 320, height: 800 });
    await openOverview(extPage, extensionId);
    await extPage.getByRole('button', { name: '平台分布', exact: true }).click();

    const bounds = await extPage.locator('[data-platform-card]').evaluateAll((rows) =>
      rows.map((row) => {
        const rect = row.getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      }),
    );
    expect(bounds.length).toBeGreaterThan(0);
    expect(bounds.every(({ left, right }) => left >= 0 && right <= 320)).toBe(true);
    const overflow = await extPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });

  test('趋势图：键盘逐日移动并实时播报', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seedRecords(extPage);
    await openOverview(extPage, extensionId);

    const svg = extPage.locator('[data-analytics-trend] svg');
    await expect(svg).toHaveAttribute('tabindex', '0');
    await svg.focus();
    await extPage.keyboard.press('ArrowLeft');
    await extPage.keyboard.press('ArrowLeft');

    const live = extPage.locator('[data-analytics-trend] [aria-live]');
    const announcement = (await live.innerText()).replace(/\s+/g, ' ').trim();
    expect(announcement, '键盘移动后应播报「日期：条数」').toMatch(/^\d{1,2}\/\d{1,2}：\d+$/);

    const tip = extPage.locator('[data-analytics-trend] [data-chart-tooltip]');
    await expect(tip).toBeVisible();
    expect((await tip.innerText()).replace(/\s+/g, ' ')).toContain(announcement.split('：')[0]!);

    await extPage.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await expect(live).toHaveText('');
  });

  test('减弱动效：图表不做入场变换', async ({ extContext, extensionId }) => {
    const page = await extContext.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await extPageSeedThenOpen(page, extensionId);

    const state = await page.evaluate(() => {
      const bar = document.querySelector('[data-analytics-bars] > div > div > div');
      const arc = document.querySelector('[data-analytics-donut] circle[stroke-dasharray]');
      return {
        transition: bar ? getComputedStyle(bar).transitionProperty : null,
        transform: bar ? getComputedStyle(bar).transform : null,
        dash: arc?.getAttribute('stroke-dasharray') ?? null,
      };
    });
    expect(state.transition, 'reduced-motion 下柱子不做过渡').toBe('none');
    expect(state.transform, '减弱动效时保持静态').toBe('none');
    expect(state.dash ?? '', '环形图直接画满').not.toMatch(/^0px/);
    await page.close();
  });
});

/** 播种 + 打开（减弱动效用例自己新建页面，避免复用已加载的页面）。 */
async function extPageSeedThenOpen(
  page: import('@playwright/test').Page,
  extensionId: string,
): Promise<void> {
  await page.goto(optionsUrl(extensionId), { waitUntil: 'load' });
  await setStoredLanguage(page, 'zh-CN');
  await seedRecords(page);
  await openOverview(page, extensionId);
}
