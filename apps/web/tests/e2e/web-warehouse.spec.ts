/**
 * 数据仓库视图端到端（ADR-118/119/122）：
 * 概览口径 → 分布百分比 → 跨实体检索（媒体详情深链接 / 记录外链）→
 * 空态复位 → 服务流事件 → 错误态重试 → 三语切换。
 *
 * 种子经 server API 直写（跨进程落库，不采信 UI 文案）；页面由 server 同源托管
 * apps/web/dist，务必先 `npm run web:build`（`npm run web:e2e` 自带构建）。
 */
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { boot, expectNoOverflow, setLocale, teardown, type Booted } from './ui-probe-helpers';

async function seedRecords(base: string): Promise<void> {
  const pagination = Array.from({ length: 12 }, (_, index) => ({
    key: `movie::page${index}`,
    record: {
      url: `https://movie.douban.com/subject/page${index}/`,
      status: 0,
      rating: 0,
      comment: `分页条目 ${index + 1}`,
      updatedAt: `2026-11-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
      linkedIds: {},
    },
  }));
  const response = await fetch(`${base}/api/ingest/records`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      store: 'douban_records',
      entries: [
        {
          key: 'movie::1292052',
          record: {
            url: 'https://movie.douban.com/subject/1292052/',
            status: 2,
            rating: 9,
            comment: '希望是件好事',
            updatedAt: '2026-12-03T00:00:00.000Z',
            linkedIds: {},
          },
        },
        {
          key: 'tv::111',
          record: {
            url: 'https://movie.douban.com/subject/111/',
            status: 1,
            rating: 6,
            comment: '黑镜 未来科技',
            updatedAt: '2026-12-02T00:00:00.000Z',
            linkedIds: {},
          },
        },
        {
          key: 'movie::1291546',
          record: {
            url: 'https://movie.douban.com/subject/1291546/',
            status: 1,
            rating: 0,
            comment: '',
            updatedAt: '2026-12-01T00:00:00.000Z',
            linkedIds: {},
          },
        },
        ...pagination,
      ],
    }),
  });
  expect(response.status, 'ingest records').toBe(200);
}

async function bootWarehouse(): Promise<Booted> {
  const booted = await boot('movies');
  await seedRecords(booted.base);
  return booted;
}

async function openWarehouse(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.locator('button[data-view="warehouse"]').click();
  await expect(page.locator('.warehouse')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.wh-stat')).toHaveCount(6);
}

test.describe('数据仓库视图', () => {
  test('概览/分布/检索/事件全链路', async ({ page }) => {
    const booted = await bootWarehouse();
    try {
      await openWarehouse(page, booted.base);

      // 标题层级：main 内 h2 = 视图名；各 section 用 h3
      await expect(page.locator('main .wh-title')).toHaveText('数据仓库');
      expect(await page.title()).toBe('数据仓库 · UMM 本地库');
      await expect(page.locator('.wh-section-title').first()).toHaveText('全库概览');

      // 检索框：显式 label 提供可访问名，hint 经 aria-describedby 落到内层 input
      const searchBox = page.getByRole('searchbox', { name: '关键词' });
      await expect(searchBox).toBeVisible();
      await expect(searchBox).toHaveAttribute('aria-describedby', 'wh-search-hint');
      await expect(page.locator('#wh-search-hint')).toContainText('每页 10 条');

      // 六张统计卡：主体 / 镜像行 / 已完成 / 标注 / 关联 / 均分
      await expect(page.locator('.wh-stat-value')).toHaveText(['2', '15', '1', '1', '2', '8.0']);

      // 类型分布：只有 movie（2 个，100%），均分 8.0
      const kindsPanel = page.locator('.wh-panel', { hasText: '类型分布' });
      await expect(kindsPanel.locator('.wh-bar-row')).toHaveCount(1);
      await expect(kindsPanel.locator('.wh-bar-row').first()).toContainText('100%');
      await expect(kindsPanel.locator('.wh-bar-row').first()).toContainText('均分 8.0');

      // 状态分布固定四档；已完成 1 / 想看 1
      const statusPanel = page.locator('.wh-panel', { hasText: '观看状态' });
      await expect(statusPanel.locator('.wh-bar-row')).toHaveCount(4);
      await expect(statusPanel.locator('.wh-bar-row').nth(2)).toContainText('看过');
      await expect(statusPanel.locator('.wh-bar-row').nth(2)).toContainText('50%');
      await expect(statusPanel.locator('.wh-bar-row').nth(1)).toContainText('想看');

      // 平台分布：tmdb 2 条关联
      const platformPanel = page.locator('.wh-panel', { hasText: '平台分布' });
      await expect(platformPanel.locator('.wh-bar-row')).toHaveCount(1);
      await expect(platformPanel.locator('.wh-bar-row').first()).toContainText('tmdb');

      // 活动面板：固定 7 档；种子产生 3 个事件（2 media.created + 1 records.upserted）
      const activityPanel = page.locator('.wh-panel', { hasText: '近 7 日活动' });
      await expect(activityPanel.locator('.wh-bar-row')).toHaveCount(7);
      await expect(activityPanel).toContainText('持久化事件共 3 个');
      await expect(activityPanel.locator('.wh-bar-row').last()).toContainText('3 个事件');

      // 深度分析：评分固定 11 档、年份 2 档、题材空态、高分榜 2 条（10/6 分）
      const ratingsPanel = page.locator('.wh-panel', { hasText: '评分分布' });
      await expect(ratingsPanel.locator('.wh-bar-row')).toHaveCount(11);
      await expect(ratingsPanel.locator('.wh-bar-row').last()).toContainText('1 · 50%');
      const yearsPanel = page.locator('.wh-panel', { hasText: '年份分布' });
      await expect(yearsPanel.locator('.wh-bar-row')).toHaveCount(2);
      await expect(yearsPanel.locator('.wh-bar-row').first()).toContainText('2023');
      const genresPanel = page.locator('.wh-panel', { hasText: '题材 Top 10' });
      await expect(genresPanel).toContainText('暂无题材数据');
      const topPanel = page.locator('.wh-panel', { hasText: '高分榜' });
      await expect(topPanel.locator('.wh-top-item')).toHaveCount(2);
      await expect(topPanel.locator('.wh-top-item').first()).toContainText('星际穿越');
      await expect(topPanel.locator('.wh-top-item').last()).toContainText('奥本海默');
      await topPanel.locator('.wh-top-item').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.mv-drawer')).toContainText('星际穿越');
      await page.locator('.mv-drawer').getByRole('button', { name: '关闭' }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden();
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.wh-stat')).toHaveCount(6);

      // 完整性审计：只读检查，种子库应零问题
      await page.getByRole('button', { name: '运行审计' }).click();
      await expect(page.getByText('未发现问题')).toBeVisible({ timeout: 15_000 });
      const auditPanel = page.locator('.wh-audit');
      await expect(auditPanel).toContainText('ok');
      await expect(auditPanel).toContainText('v16');

      // 深度检查：勾选后请求带 deep=1，仍应零问题
      await auditPanel
        .getByRole('checkbox', { name: '深度检查' })
        .setChecked(true, { force: true });
      const deepAudit = page.waitForResponse((response) =>
        response.url().includes('/api/warehouse/audit?deep=1'),
      );
      await page.getByRole('button', { name: '运行审计' }).click();
      expect((await deepAudit).status()).toBe(200);
      await expect(page.getByText('未发现问题')).toBeVisible({ timeout: 15_000 });
      await expect(auditPanel).toContainText('外键检查');
      await expect(auditPanel).toContainText('0');
      const auditDownload = page.waitForEvent('download');
      await auditPanel.getByRole('button', { name: '导出报告' }).click();
      const reportPath = await (await auditDownload).path();
      const report = JSON.parse(fs.readFileSync(reportPath!, 'utf8')) as {
        audit: { schemaVersion: number; integrity: string };
      };
      expect(report.audit.schemaVersion).toBe(16);
      expect(report.audit.integrity).toBe('ok');

      // 检索：媒体命中 → 播放详情深链接
      const search = page.locator('.wh-search input[type="search"]');
      await search.fill('星际');
      await page.getByRole('button', { name: '检索' }).click();
      await expect(page.locator('.wh-result')).toHaveCount(1);
      await expect(page.locator('.wh-result').first()).toContainText('媒体主体');
      await expect(page.locator('.wh-result').first()).toContainText('星际穿越');
      await page.getByRole('button', { name: '打开详情' }).click();
      await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.mv-drawer')).toContainText('星际穿越');
      await page.locator('.mv-drawer').getByRole('button', { name: '关闭' }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 回到数据仓库（hash 已被 App 清理，视图可反复进入）
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.wh-stat')).toHaveCount(6);

      // 检索：镜像记录命中 → 原始外链
      const searchAgain = page.locator('.wh-search input[type="search"]');
      await searchAgain.fill('1292052');
      await page.getByRole('button', { name: '检索' }).click();
      await expect(page.locator('.wh-result')).toHaveCount(1);
      await expect(page.locator('.wh-result').first()).toContainText('镜像记录');
      const external = page.getByRole('link', { name: '打开原始链接' });
      await expect(external).toHaveAttribute('href', 'https://movie.douban.com/subject/1292052/');
      await expect(external).toHaveAttribute('target', '_blank');

      // 分页：12 条「分页」记录，首页 10 条 + 加载更多 → 12 条，按钮消失
      await searchAgain.fill('分页');
      await page.getByRole('button', { name: '检索' }).click();
      await expect(page.locator('.wh-result')).toHaveCount(10);
      const more = page.getByRole('button', { name: '加载更多' });
      await expect(more).toBeVisible();
      await more.click();
      await expect(page.locator('.wh-result')).toHaveCount(12);
      await expect(more).toHaveCount(0);

      // 空态：无匹配 → 清空并重试 → 输入恢复为空
      await searchAgain.fill('zzzz-no-match');
      await page.getByRole('button', { name: '检索' }).click();
      await expect(page.getByText('没有匹配结果')).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: '清空并重试' }).click();
      await expect(searchAgain).toHaveValue('');

      // 服务流事件：新→旧（最近一次是 records.upserted）
      const events = page.locator('.wh-event');
      await expect(events).toHaveCount(3);
      await expect(events.first()).toContainText('records.upserted');
      await expect(page.locator('.wh-event-type')).toHaveText([
        'records.upserted',
        'media.created',
        'media.created',
      ]);

      // 三语：切到英文，标题/统计/按钮全部跟随
      await setLocale(page, 'en');
      await expect(page.locator('main .wh-title')).toHaveText('Data Warehouse');
      expect(await page.title()).toBe('Data Warehouse · UMM Local Library');
      await expect(page.getByRole('button', { name: 'Search' })).toBeVisible();
      await setLocale(page, 'zh-CN');
      await expect(page.locator('main .wh-title')).toHaveText('数据仓库');

      // Reflow：窄屏下页面不得出现横向滚动（结果卡/分布条/事件类型都靠折行消化）
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(300);
        await expectNoOverflow(page);
      }
    } finally {
      teardown(booted);
    }
  });

  test('错误态：概览不可达给出横幅；重试后恢复', async ({ page }) => {
    const booted = await bootWarehouse();
    try {
      await page.route('**/api/warehouse/overview', (route) => route.abort());
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.warehouse')).toBeVisible({ timeout: 15_000 });
      const alert = page.locator('.wh-alert').first();
      await expect(alert).toBeVisible();
      await expect(alert).toContainText('网络连接失败');
      await expect(page.locator('.wh-stat')).toHaveCount(0);

      await page.unroute('**/api/warehouse/overview');
      await alert.getByRole('button', { name: '重试' }).click();
      await expect(page.locator('.wh-stat')).toHaveCount(6);
      await expect(page.locator('.wh-alert')).toHaveCount(0);
    } finally {
      teardown(booted);
    }
  });

  test('年份分布点击 → 电影墙预置年份筛选', async ({ page }) => {
    const booted = await bootWarehouse();
    try {
      await openWarehouse(page, booted.base);
      const yearsPanel = page.locator('.wh-panel', { hasText: '年份分布' });
      await expect(yearsPanel.locator('.wh-bar-row')).toHaveCount(2);
      await yearsPanel.getByRole('button', { name: /2014/ }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 15_000 });
      await expect(page.locator('.mv-wall')).toContainText('星际穿越');
    } finally {
      teardown(booted);
    }
  });

  test('评分分布点击 → 电影墙预置最低评分筛选', async ({ page }) => {
    const booted = await bootWarehouse();
    try {
      await openWarehouse(page, booted.base);
      const ratingsPanel = page.locator('.wh-panel', { hasText: '评分分布' });
      await ratingsPanel.getByRole('button', { name: /10 分/ }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 15_000 });
    } finally {
      teardown(booted);
    }
  });

  test('题材分布点击 → 电影墙预置题材筛选', async ({ page }) => {
    const booted = await bootWarehouse();
    try {
      const response = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'movie',
          title: '题材测试片',
          year: 2020,
          genres: ['科幻'],
          links: [{ platform: 'tmdb', providerId: 'genre-drilldown-1' }],
        }),
      });
      expect(response.status).toBe(201);
      await openWarehouse(page, booted.base);
      const genresPanel = page.locator('.wh-panel', { hasText: '题材 Top 10' });
      await genresPanel.getByRole('button', { name: /科幻/ }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 15_000 });
      await expect(page.locator('.mv-wall')).toContainText('题材测试片');
    } finally {
      teardown(booted);
    }
  });

  test('类型/状态分布点击 → 电影墙预置类型与状态筛选', async ({ page }) => {
    const booted = await bootWarehouse();
    try {
      const seeded = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'tv',
          title: '剧集测试片',
          year: 2020,
          links: [{ platform: 'tmdb', providerId: 'kind-drilldown-1' }],
        }),
      });
      expect(seeded.status).toBe(201);
      const noTmdb = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'movie',
          title: '无 TMDB 平台片',
          links: [{ platform: 'douban', providerId: 'kind-drilldown-2' }],
        }),
      });
      expect(noTmdb.status).toBe(201);
      await openWarehouse(page, booted.base);

      const kindsPanel = page.locator('.wh-panel', { hasText: '类型分布' });
      await kindsPanel.getByRole('button', { name: /剧集/ }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 15_000 });
      await expect(page.locator('.mv-wall')).toContainText('剧集测试片');

      await page.locator('button[data-view="warehouse"]').click();
      const platformPanel = page.locator('.wh-panel', { hasText: '平台分布' });
      await platformPanel.getByRole('button', { name: /tmdb/ }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2, { timeout: 15_000 });

      await page.locator('[data-filter-trigger]').click();
      const platformChip = page.locator('.mv-filter-dialog').getByRole('button', { name: 'tmdb' });
      await expect(platformChip).toBeVisible();
      await platformChip.click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(3, { timeout: 15_000 });
      const platformSelect = page
        .locator('.mv-filter-dialog')
        .getByRole('combobox', { name: '平台' });
      await platformSelect.click();
      await page.getByRole('listbox').getByRole('option', { name: 'douban' }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 15_000 });
      await expect(page.locator('.mv-wall')).toContainText('无 TMDB 平台片');
      await platformSelect.click();
      await page.getByRole('listbox').getByRole('option', { name: '全部平台' }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(3, { timeout: 15_000 });
      await page.keyboard.press('Escape');

      await page.locator('button[data-view="warehouse"]').click();
      const statusPanel = page.locator('.wh-panel', { hasText: '观看状态' });
      await statusPanel.getByRole('button', { name: /看过/ }).click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(1, { timeout: 15_000 });
      await expect(page.locator('.mv-wall')).toContainText('星际穿越');
    } finally {
      teardown(booted);
    }
  });
});
