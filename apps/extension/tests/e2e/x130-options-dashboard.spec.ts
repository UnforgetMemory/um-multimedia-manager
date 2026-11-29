import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X130 — 概览仪表台回归：多样图表区块齐全、主题动态、窄屏不溢出。
 *
 * 图表实现为轻量 SVG/DOM（无 ECharts 依赖），但保留图表语义：
 * 趋势面积图、状态/类型环形图、评分/星期柱状图 + 既有热力图/年度统计/每日详情。
 */

const optionsUrl = (id: string): string => `chrome-extension://${id}/options.html#/overview`;

test.describe('概览数据中心仪表台', () => {
  test('仪表台区块齐全：KPI/趋势/双环形/双柱状/平台/热力/年度/每日详情', async ({
    extPage,
    extensionId,
  }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });

    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({
      timeout: 30_000,
    });
    await expect(extPage.getByRole('heading', { name: '数据中心' })).toBeVisible();

    // KPI 带（7 张）
    await expect(extPage.locator('[data-analytics-kpi]')).toHaveCount(4);
    // 趋势面积图：30 个数据点
    const trend = extPage.locator('[data-analytics-trend]');
    await expect(trend).toBeVisible();
    expect(await trend.locator('circle').count()).toBeGreaterThanOrEqual(30);
    // 双环形（状态 + 类型）
    await expect(extPage.locator('[data-analytics-donut]')).toHaveCount(2);
    // 双柱状（评分 10 列 + 星期 7 列）
    const barGroups = extPage.locator('[data-analytics-bars]');
    await expect(barGroups).toHaveCount(2);
    await expect(barGroups.nth(0).locator(':scope > div')).toHaveCount(10);
    await expect(barGroups.nth(1).locator(':scope > div')).toHaveCount(7);
    // 既有分析区块并入仪表台，不再用子标签切换
    const platformDisclosure = extPage.getByRole('button', { name: '平台分布', exact: true });
    await expect(platformDisclosure).toBeVisible();
    await expect(platformDisclosure).toHaveAttribute('aria-expanded', 'false');
    await platformDisclosure.click();
    await expect(platformDisclosure).toHaveAttribute('aria-expanded', 'true');
    await expect(extPage.getByText('年度统计').first()).toBeVisible();

    expect(
      await extPage.getByRole('button', { name: '每日记录', exact: true }).count(),
      '概览不应再有冗余的「每日记录」折叠入口',
    ).toBe(0);
    await expect(extPage.getByText('每日详情', { exact: true }).first()).toBeVisible();
    expect(
      await extPage.getByRole('button', { name: '最近一周', exact: true }).count(),
      '概览不应再有「最近一周」折叠入口',
    ).toBe(0);
    expect(await extPage.locator('[data-weekly-detail]').count(), '每日详情应直接挂载').toBe(7);
    expect(await extPage.locator('.heatmap-cell').count()).toBeGreaterThan(0);
  });

  test('图表颜色随主题动态切换（令牌驱动，不是写死色值）', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-trend]')).toBeVisible({ timeout: 30_000 });

    const readTrendStroke = () =>
      extPage.evaluate(() => {
        const svg = document.querySelector('[data-analytics-trend]');
        const paths = [...(svg?.querySelectorAll('path') ?? [])];
        for (const path of paths) {
          const stroke = getComputedStyle(path).stroke;
          if (stroke && stroke !== 'none') return stroke;
        }
        return null;
      });

    const lightStroke = await readTrendStroke();
    expect(lightStroke, '趋势线应有可见 stroke').not.toBeNull();

    await extPage.evaluate(() =>
      localStorage.setItem('umm:appearance', JSON.stringify({ theme: 'dark' })),
    );
    await extPage.reload({ waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-trend]')).toBeVisible({ timeout: 30_000 });
    const darkStroke = await readTrendStroke();
    expect(darkStroke, '深色主题应重算出 stroke').not.toBeNull();
    expect(darkStroke, '趋势线颜色应随主题翻转').not.toBe(lightStroke);
  });

  test('320px 窄屏：仪表台不横向溢出、图表与灵动岛不被裁切', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 320, height: 800 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({
      timeout: 30_000,
    });
    await extPage.waitForTimeout(500);

    const metrics = await extPage.evaluate(() => {
      const de = document.documentElement;
      const charts = [...document.querySelectorAll('[data-analytics-trend]')];
      const overflowCharts = charts.filter((chart) => {
        const rect = chart.getBoundingClientRect();
        return rect.right > window.innerWidth + 1 || rect.left < -1;
      }).length;
      const island = document.querySelector('[data-umm-nav-island]');
      const islandRect = island?.getBoundingClientRect() ?? null;
      return {
        overflowX: de.scrollWidth > window.innerWidth + 1,
        overflowCharts,
        islandVisible: islandRect
          ? islandRect.left >= -1 &&
            islandRect.right <= window.innerWidth + 1 &&
            islandRect.bottom <= window.innerHeight + 1
          : false,
        donuts: document.querySelectorAll('[data-analytics-donut]').length,
        bars: document.querySelectorAll('[data-analytics-bars]').length,
      };
    });
    expect(metrics.overflowX, '窄屏不应出现页面横向滚动').toBe(false);
    expect(metrics.overflowCharts, '图表不应越出视口').toBe(0);
    expect(metrics.islandVisible, '底部灵动岛应完整可见').toBe(true);
    expect(metrics.donuts, '窄屏仍应渲染双环形（状态/类型）').toBe(2);
    expect(metrics.bars, '窄屏仍应渲染双柱状').toBe(2);
  });
});
