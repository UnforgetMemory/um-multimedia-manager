import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 大屏密度矩阵（720p → 2160p）：
 * - 电影 hero 标题字号随 theme.css 固定档位 24 / 28 / 32 / 36；
 * - 卡片标题 / 副标题 / 角标与工具控件高度同步上移一档（证明 app 样式走 --ui-font-size-*，
 *   未写死 px —— 后者会在 1080p 以上停止缩放）；
 * - 海报墙内层宽度 1600 → 1840 / 2080 / 2320（1080p / 1440p / 4K）；
 * - gutter 36 → 48 / 56 / 64；
 * - 任意档位无页面横向溢出。
 *
 * 宽度以 `documentElement.clientWidth`（已扣滚动条）为基准计算，不写死减 15px。
 */

interface DensityStep {
  width: number;
  height: number;
  name: string;
  hero: number;
  gutter: number;
  maxWidth: number;
  cardTitle: number;
  cardSub: number;
  cardBadge: number;
  control: number;
  brand: number;
}

const STEPS: DensityStep[] = [
  {
    width: 1280,
    height: 720,
    name: '720p',
    hero: 24,
    gutter: 36,
    maxWidth: 1600,
    cardTitle: 14,
    cardSub: 12,
    cardBadge: 11,
    control: 36,
    brand: 20,
  },
  {
    width: 1920,
    height: 1080,
    name: '1080p',
    hero: 28,
    gutter: 48,
    maxWidth: 1840,
    cardTitle: 16,
    cardSub: 13,
    cardBadge: 12,
    control: 40,
    brand: 24,
  },
  {
    width: 2560,
    height: 1440,
    name: '1440p',
    hero: 32,
    gutter: 56,
    maxWidth: 2080,
    cardTitle: 18,
    cardSub: 14,
    cardBadge: 13,
    control: 44,
    brand: 28,
  },
  {
    width: 3840,
    height: 2160,
    name: '2160p',
    hero: 36,
    gutter: 64,
    maxWidth: 2320,
    cardTitle: 20,
    cardSub: 16,
    cardBadge: 14,
    control: 48,
    brand: 32,
  },
];

test.describe('web 大屏密度矩阵', () => {
  test('电影墙 + 记录镜像：字号 / 内容宽度 / 顶栏 bleed 四档递增且无横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card').first()).toBeVisible({ timeout: 20_000 });

      for (const step of STEPS) {
        await page.setViewportSize({ width: step.width, height: step.height });
        await page.waitForTimeout(350);
        const m = await page.evaluate(() => {
          const hero = document.querySelector<HTMLElement>('.mv-hero h2');
          const heroSection = document.querySelector<HTMLElement>('.mv-hero');
          const wall = document.querySelector<HTMLElement>('.mv-wall');
          const card = document.querySelector<HTMLElement>('.mv-wall .mv-card');
          const title = card?.querySelector<HTMLElement>('.title');
          const sub = card?.querySelector<HTMLElement>('.sub');
          const badge = card?.querySelector<HTMLElement>('.mv-badge');
          const trigger = document.querySelector<HTMLElement>('.mv-search-trigger');
          const brand = document.querySelector<HTMLElement>('.topbar h1');
          const sizeOf = (el: HTMLElement | null | undefined) =>
            el ? Number.parseFloat(getComputedStyle(el).fontSize) : 0;
          return {
            clientWidth: document.documentElement.clientWidth,
            heroSize: sizeOf(hero),
            heroPadTop: heroSection
              ? Number.parseFloat(getComputedStyle(heroSection).paddingTop)
              : 0,
            wallWidth: wall ? Math.round(wall.getBoundingClientRect().width) : 0,
            // 自定义属性保留 clamp() 文本，必须读已解析的 padding 才是实际 gutter。
            gutter: wall ? Number.parseFloat(getComputedStyle(wall).paddingLeft) : 0,
            wallPadTop: wall ? Number.parseFloat(getComputedStyle(wall).paddingTop) : 0,
            cardTitle: sizeOf(title),
            cardSub: sizeOf(sub),
            cardBadge: sizeOf(badge),
            controlHeight: trigger ? Math.round(trigger.getBoundingClientRect().height) : 0,
            brandSize: sizeOf(brand),
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });

        expect(m.overflowX, `${step.name} 不应横向溢出`).toBe(false);
        expect(m.heroSize, `${step.name} hero 标题字号`).toBe(step.hero);
        // 720p 高度档：矮视口收紧垂直节奏；其余档恢复常规留白
        const compact = step.height <= 820;
        expect(m.heroPadTop, `${step.name} hero 顶部留白`).toBe(compact ? 20 : 32);
        expect(m.wallPadTop, `${step.name} 墙顶留白`).toBe(compact ? 12 : 20);
        expect(m.cardTitle, `${step.name} 卡片标题字号`).toBe(step.cardTitle);
        expect(m.cardSub, `${step.name} 卡片副标题字号`).toBe(step.cardSub);
        expect(m.cardBadge, `${step.name} 卡片角标字号`).toBe(step.cardBadge);
        expect(m.controlHeight, `${step.name} 工具控件高度`).toBe(step.control);
        // 顶栏品牌 = title-lg 阶梯：手机档降一档（title），大屏档必须继续上移
        expect(m.brandSize, `${step.name} 顶栏品牌字号`).toBe(step.brand);
        expect(m.gutter, `${step.name} gutter`).toBe(step.gutter);

        const expected = Math.min(m.clientWidth, step.maxWidth);
        expect(m.wallWidth, `${step.name} 海报墙宽度`).toBeGreaterThanOrEqual(expected - 2);
        expect(m.wallWidth, `${step.name} 海报墙宽度`).toBeLessThanOrEqual(expected + 2);

        // 4K：浮层宽度随字号档位上移（Dialog data-width=sm/md 的媒体查询）
        if (step.name === '2160p') {
          await page.getByRole('button', { name: '＋ 添加条目' }).click();
          const create = page.getByRole('dialog', { name: '添加条目' });
          await expect(create).toBeVisible();
          const createWidth = await create.evaluate((el) =>
            Math.round(el.getBoundingClientRect().width),
          );
          expect(createWidth, '4K 创建对话框宽度 = 42rem').toBe(672);
          await page.keyboard.press('Escape');
          await expect(create).toBeHidden();

          await page.locator('.mv-search-trigger').click();
          const filter = page.locator('.mv-filter-dialog');
          await expect(filter).toBeVisible();
          const filterWidth = await filter.evaluate((el) =>
            Math.round(el.getBoundingClientRect().width),
          );
          expect(filterWidth, '4K 筛选对话框宽度 = 960px').toBe(960);
          await page.keyboard.press('Escape');
          await expect(filter).toBeHidden();

          // Toast 宽度：base 448（max-w-md）→ 4K 42rem（672）。用同 class 探针读规则，
          // 不依赖真实 toast 生命周期。
          // 抽屉宽度：应用层 .mv-drawer 与 primitive 的 max-w-[560px] 同特异性，
          // 谁生效取决于样式注入顺序 —— 必须实测，不能靠推断。
          await page.locator('.mv-wall .mv-card').first().click();
          const drawer = page.locator('.mv-drawer');
          await expect(drawer).toBeVisible({ timeout: 10_000 });
          const drawerWidth = await drawer.evaluate((el) =>
            Math.round(el.getBoundingClientRect().width),
          );
          expect(drawerWidth, '4K 抽屉宽度 = 800px').toBe(800);
          const posterWidth = await page
            .locator('.mv-drawer .big-poster')
            .evaluate((el) => Math.round(el.getBoundingClientRect().width));
          expect(posterWidth, '4K 大海报宽度 = 192px').toBe(192);
          await page.keyboard.press('Escape');
          await expect(drawer).toBeHidden({ timeout: 10_000 });

          const toastMax = await page.evaluate(() => {
            const probe = document.createElement('div');
            probe.className = 'ui-toast-item';
            document.body.append(probe);
            const value = getComputedStyle(probe).maxWidth;
            probe.remove();
            return value;
          });
          expect(toastMax, '4K toast 最大宽度 = 42rem').toBe('672px');
        }
      }

      // 记录视图：壳 padding 变化时顶栏负外边距必须同步，否则 1080p+ 顶栏内缩 8px
      // ≤720 手机档：品牌降一档（title 16）——宽壳 .shell.shell--wide 的字号声明必须让位，
      // 否则特异性 0,2,1 会压掉媒体查询覆盖，手机档仍是 20px。
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      const phone = await page.evaluate(() => {
        const brand = document.querySelector<HTMLElement>('.topbar h1');
        return {
          brand: brand ? Number.parseFloat(getComputedStyle(brand).fontSize) : 0,
          wide: !!document.querySelector('.shell.shell--wide'),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      expect(phone.wide, '手机档仍是宽壳（字号规则竞争成立）').toBe(true);
      expect(phone.brand, '手机档品牌字号 = title 16px').toBe(16);
      expect(phone.overflowX, '手机档无横向溢出').toBe(false);

      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records')).toBeVisible({ timeout: 15_000 });
      for (const step of STEPS) {
        await page.setViewportSize({ width: step.width, height: step.height });
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const shell = document.querySelector<HTMLElement>('.shell');
          const topbar = document.querySelector<HTMLElement>('.topbar');
          if (!shell || !topbar) return null;
          const shellRect = shell.getBoundingClientRect();
          const topbarRect = topbar.getBoundingClientRect();
          return {
            shellLeft: Math.round(shellRect.left),
            shellWidth: Math.round(shellRect.width),
            shellPad: Number.parseFloat(getComputedStyle(shell).paddingLeft),
            topbarLeft: Math.round(topbarRect.left),
            topbarWidth: Math.round(topbarRect.width),
            topbarPad: Number.parseFloat(getComputedStyle(topbar).paddingLeft),
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
        expect(m, `${step.name} 记录视图壳存在`).not.toBeNull();
        expect(m!.overflowX, `${step.name} 记录视图不应横向溢出`).toBe(false);
        expect(m!.topbarLeft, `${step.name} 顶栏左缘贴齐壳`).toBe(m!.shellLeft);
        expect(m!.topbarWidth, `${step.name} 顶栏宽度等于壳宽`).toBe(m!.shellWidth);
        expect(m!.topbarPad, `${step.name} 顶栏内边距等于壳内边距`).toBe(m!.shellPad);
      }
    } finally {
      teardown(booted);
    }
  });

  test('中间宽度 721–1024：顶栏单行 + 记录表单列切换', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card').first()).toBeVisible({ timeout: 20_000 });

      const MID = [
        { width: 721, height: 720, compact: true },
        { width: 768, height: 720, compact: true },
        { width: 900, height: 900, compact: true },
        { width: 960, height: 900, compact: true },
        { width: 1024, height: 720, compact: false },
      ];

      for (const step of MID) {
        await page.setViewportSize({ width: step.width, height: step.height });
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const topbar = document.querySelector<HTMLElement>('.topbar');
          const controls = document.querySelector<HTMLElement>('.topbar-controls');
          const health = document.querySelector<HTMLElement>('.topbar-health');
          const h1 = document.querySelector<HTMLElement>('.topbar h1');
          return {
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            topbarHeight: topbar ? Math.round(topbar.getBoundingClientRect().height) : 0,
            controlsHeight: controls ? Math.round(controls.getBoundingClientRect().height) : 0,
            healthDisplay: health ? getComputedStyle(health).display : null,
            h1WhiteSpace: h1 ? getComputedStyle(h1).whiteSpace : null,
          };
        });
        expect(m.overflowX, `${step.width} 不应横向溢出`).toBe(false);
        expect(m.topbarHeight, `${step.width} 顶栏应单行`).toBeLessThanOrEqual(72);
        expect(m.controlsHeight, `${step.width} 语言/主题应单行`).toBeLessThanOrEqual(44);
        expect(m.h1WhiteSpace, `${step.width} 品牌不换行`).toBe('nowrap');
        if (step.compact) {
          expect(m.healthDisplay, `${step.width} 健康态让位`).toBe('none');
        } else {
          expect(m.healthDisplay, `${step.width} 健康态保留`).not.toBe('none');
        }
      }

      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records')).toBeVisible({ timeout: 15_000 });
      for (const step of MID) {
        await page.setViewportSize({ width: step.width, height: step.height });
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const layout = document.querySelector<HTMLElement>('.layout');
          const records = document.querySelector<HTMLElement>('.records');
          const shell = document.querySelector<HTMLElement>('.shell');
          const pad = shell ? Number.parseFloat(getComputedStyle(shell).paddingLeft) : 0;
          const storesList = document.querySelector<HTMLElement>('.stores ul');
          return {
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            columns: layout ? getComputedStyle(layout).gridTemplateColumns.split(' ').length : 0,
            recordsWidth: records ? Math.round(records.getBoundingClientRect().width) : 0,
            contentWidth: shell ? Math.round(shell.getBoundingClientRect().width - pad * 2) : 0,
            storesDirection: storesList ? getComputedStyle(storesList).flexDirection : null,
          };
        });
        expect(m.overflowX, `${step.width} 记录视图不应横向溢出`).toBe(false);
        if (step.compact) {
          expect(m.columns, `${step.width} 记录表单列`).toBe(1);
          expect(m.recordsWidth, `${step.width} 记录卡占满壳宽`).toBeGreaterThanOrEqual(
            m.contentWidth - 2,
          );
          if (m.storesDirection) {
            expect(m.storesDirection, `${step.width} 侧栏横向`).toBe('row');
          }
        } else {
          expect(m.columns, `${step.width} 记录表双列`).toBe(2);
          expect(m.recordsWidth, `${step.width} 记录卡让出侧栏`).toBeLessThan(m.contentWidth - 200);
        }
      }
    } finally {
      teardown(booted);
    }
  });

  test('记录详情：720p→2160p 弹窗宽度与事实表标签列阶梯', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr').first()).toBeVisible({
        timeout: 15_000,
      });
      await page.locator('.records table tbody tr').first().click();
      const panel = page.locator('.detail-panel');
      await expect(panel).toBeVisible({ timeout: 10_000 });

      for (const step of [
        { width: 1280, height: 720, panel: 720, label: 140 },
        { width: 1920, height: 1080, panel: 800, label: 160 },
        { width: 2560, height: 1440, panel: 896, label: 180 },
        { width: 3840, height: 2160, panel: 992, label: 200 },
      ]) {
        await page.setViewportSize({ width: step.width, height: step.height });
        await page.waitForTimeout(300);
        const m = await page.evaluate(() => {
          const panelEl = document.querySelector<HTMLElement>('.detail-panel');
          const grid = document.querySelector<HTMLElement>('.detail-grid');
          return {
            panelWidth: panelEl ? Math.round(panelEl.getBoundingClientRect().width) : 0,
            labelWidth: grid
              ? Number.parseFloat(getComputedStyle(grid).gridTemplateColumns.split(' ')[0]!)
              : 0,
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
        expect(m.overflowX, `${step.width} 记录详情不应横向溢出`).toBe(false);
        expect(m.panelWidth, `${step.width} 记录详情宽度`).toBe(step.panel);
        expect(m.labelWidth, `${step.width} 事实表标签列`).toBe(step.label);
      }
    } finally {
      teardown(booted);
    }
  });
});
