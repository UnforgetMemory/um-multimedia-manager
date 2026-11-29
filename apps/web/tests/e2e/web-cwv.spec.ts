import { test, expect, type Page } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * Core Web Vitals 守卫（LCP / CLS）——真实 Chromium + 生产构建 + 真 server。
 *
 * 背景（2026-11-25 性能审计）：仓库已有「预算体积」「骨架与真实卡同高」等断言，但**没有真实加载
 * 体验度量**；拆包/图片优先级/content-visibility 这类改动没有可回归的 LCP/CLS 证据。
 *
 * 本 spec：
 *   1. 启动度量：FCP/LCP 必须在场（排除「observer 没装上」的假绿），LCP ≤2.5s、CLS ≤0.10；
 *   2. 测量自证：加载完成后注入一个 120px 块 → CLS 必须随之增加（证明布局位移确实被采集，
 *      否则阈值断言只是空转）；
 *   3. 海报优先级与首屏外延迟绘制契约（ADR-038 D3/D4）：首屏 4 张 eager+fetchpriority=high+
 *      decoding=async，其余 lazy+async；index≥12 才带 `mv-card--deferred`（content-visibility 成对规则）。
 *
 * 阈值刻意留余量（无头本地环境）：目的是拦「数量级/结构性回归」，不是每版卡死。
 * 说明：电影墙是页面最后一段内容，小数据集下墙的增减不移动下方元素 ⇒ CLS 结构性接近 0；
 * 本守卫的价值在「未来往 hero/顶部加元素」时立即暴露位移，而不是证明当前墙体有位移。
 */

interface ShiftLogEntry {
  value: number;
  at: number;
  input: boolean;
}

interface CwvSample {
  lcp: number;
  lcpElement: string;
  cls: number;
  fcp: number;
  shiftLog: ShiftLogEntry[];
}

async function installCwvObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = {
      lcp: 0,
      lcpElement: '',
      cls: 0,
      shiftLog: [] as ShiftLogEntry[],
    };
    (window as unknown as { __ummCwv: typeof store }).__ummCwv = store;
    // 两个 observer 各自独立注册：`layout-shift` 不支持 buffered（传了会抛 NotSupportedError，
    // 曾导致后续注册静默失败、CLS 恒 0 的假绿）。
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.startTime < store.lcp) continue;
          const element = (entry as PerformanceEntry & { element?: Element | null }).element;
          store.lcp = entry.startTime;
          store.lcpElement = element
            ? `${element.tagName.toLowerCase()}.${(element.getAttribute('class') ?? '').trim()}`
            : '(unknown)';
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      // 环境不支持时保持 0，由断言信息暴露
    }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          };
          store.shiftLog.push({
            value: shift.value,
            at: Math.round(shift.startTime),
            input: shift.hadRecentInput,
          });
          if (!shift.hadRecentInput) store.cls += shift.value;
        }
      }).observe({ type: 'layout-shift' });
    } catch {
      // 同上
    }
  });
}

async function readCwv(page: Page): Promise<CwvSample> {
  return page.evaluate(() => {
    const store = (
      window as unknown as {
        __ummCwv?: { lcp: number; lcpElement: string; cls: number; shiftLog: ShiftLogEntry[] };
      }
    ).__ummCwv ?? { lcp: 0, lcpElement: '', cls: 0, shiftLog: [] };
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    return { ...store, fcp };
  });
}

/** 追加若干带海报的影片（POST /api/media），用于铺满首屏 4 张 + 13 张以触发 deferred 档。 */
async function seedExtraMovies(base: string, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const providerId = `9000${index}`;
    const response = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'movie',
        title: `CWV 影片 ${index + 1}`,
        year: 2020,
        status: index % 2 === 0 ? 2 : 1,
        rating: 7,
        // 内联 1x1 GIF：真实 <img> 节点 + 恒立即可用（不依赖外网）
        posterUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
        links: [{ platform: 'tmdb', providerId, storeKey: `movie::${providerId}` }],
      }),
    });
    expect(response.status, `seed movie ${index} -> ${response.status}`).toBeLessThan(300);
  }
}

test.describe('Core Web Vitals 守卫（LCP / CLS）', () => {
  test('电影墙启动：LCP ≤2.5s、CLS ≤0.10（PerformanceObserver 实测）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await seedExtraMovies(booted.base, 6);
      await installCwvObservers(page);
      // 延迟媒体列表 → 骨架期可见（与 web-ui-cls 同款手法）
      await page.route('**/api/media**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 600));
        await route.continue().catch(() => {});
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await expect(page.locator('.mv-wall .mv-card').first()).toBeVisible({ timeout: 15_000 });
      // LCP 在用户输入/页面隐藏前持续更新；取稳定窗口再读
      await page.waitForTimeout(600);
      const sample = await readCwv(page);
      console.log(
        `[cwv] lcp=${sample.lcp.toFixed(0)}ms fcp=${sample.fcp.toFixed(0)}ms cls=${sample.cls.toFixed(3)} lcpElement=${sample.lcpElement} shifts=${sample.shiftLog.length}`,
      );

      expect(sample.fcp, 'FCP 未被观测到（首帧未渲染？）').toBeGreaterThan(0);
      expect(sample.lcp, `LCP 未被观测到（FCP ${sample.fcp.toFixed(0)}ms）`).toBeGreaterThan(0);
      expect(
        sample.lcp,
        `LCP ${sample.lcp.toFixed(0)}ms 超过 2500ms（FCP ${sample.fcp.toFixed(0)}ms；阈值含无头环境余量）`,
      ).toBeLessThanOrEqual(2500);
      expect(
        sample.cls,
        `CLS ${sample.cls.toFixed(3)} 超过 0.10（LCP 元素 ${sample.lcpElement}）`,
      ).toBeLessThanOrEqual(0.1);
    } finally {
      teardown(booted);
    }
  });

  test('测量自证：注入 120px 位移必须被 CLS 采集（防 observer 静默失效）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await installCwvObservers(page);
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.locator('main').waitFor();
      // 首帧稳定后再注入位移，避免被首屏合成吞掉
      await page.waitForTimeout(300);
      const before = (await readCwv(page)).cls;
      await page.evaluate(() => {
        const spacer = document.createElement('div');
        spacer.style.cssText = 'height:120px;background:rebeccapurple';
        document.querySelector('main')?.prepend(spacer);
      });
      await page.waitForTimeout(300);
      const after = (await readCwv(page)).cls;
      expect(
        after,
        `注入 120px 位移后 CLS 应从 ${before.toFixed(3)} 增加（observer/求和链路失效？）`,
      ).toBeGreaterThan(before);
    } finally {
      teardown(booted);
    }
  });

  test('海报优先级与首屏外延迟绘制契约（ADR-038 D3/D4）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      // 2(seed) + 14(带海报) = 16 张：覆盖首屏 4 张 eager、其余 lazy、index≥12 deferred
      await seedExtraMovies(booted.base, 14);
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      const cards = page.locator('.mv-wall .mv-card');
      await expect(cards).toHaveCount(16, { timeout: 15_000 });

      const rows = await cards.evaluateAll((nodes) =>
        nodes.map((card, index) => {
          const img = card.querySelector<HTMLImageElement>('.poster img');
          return {
            index,
            hasImage: img !== null,
            loading: img?.getAttribute('loading') ?? '',
            fetchpriority: img?.getAttribute('fetchpriority') ?? '',
            decoding: img?.getAttribute('decoding') ?? '',
            deferred: card.classList.contains('mv-card--deferred'),
          };
        }),
      );

      const withImage = rows.filter((row) => row.hasImage);
      expect(withImage.length, '带海报的卡片数量').toBeGreaterThanOrEqual(14);

      for (const row of withImage) {
        if (row.index < 4) {
          // 首屏前 4 张是 LCP 候选：不允许 lazy，必须高优先级（fetchpriority=high 与 lazy 互斥）
          expect(row.loading, `第 ${row.index + 1} 张应 eager`).toBe('eager');
          expect(row.fetchpriority, `第 ${row.index + 1} 张应有 fetchpriority=high`).toBe('high');
        } else {
          expect(row.loading, `第 ${row.index + 1} 张应 lazy`).toBe('lazy');
          expect(row.fetchpriority, `第 ${row.index + 1} 张不应带 fetchpriority`).toBe('');
        }
        expect(row.decoding, `第 ${row.index + 1} 张应 decoding=async`).toBe('async');
      }

      // 首屏外（index≥12）才允许 content-visibility 延迟绘制；首屏内绝不加
      for (const row of rows) {
        expect(row.deferred, `第 ${row.index + 1} 张 deferred 档位`).toBe(row.index >= 12);
      }
    } finally {
      teardown(booted);
    }
  });
});
