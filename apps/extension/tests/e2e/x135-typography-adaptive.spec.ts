import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X135 — options 大屏密度矩阵（720p → 2160p）。
 *
 * 覆盖 1280×720 / 1920×1080 / 2560×1440 / 3840×2160：
 * - 标题、KPI 标签、导航控件高度按 theme.css 固定档位递增；
 * - 概览内容宽度随容器上限 + 内边距阶梯增长；
 * - 表单 tab 容器 672 → 768（≥1280）→ 896（≥1920 封顶）；
 * - 任意档位都不得出现页面横向溢出。
 *
 * 宽度断言以 `documentElement.clientWidth`（已扣滚动条）为基准，
 * 不写死视口减 15px，避免滚动条宽度变化造成假红。
 */

const optionsUrl = (id: string, tab: string): string =>
  `chrome-extension://${id}/options.html#/${tab}`;

interface DensityStep {
  width: number;
  height: number;
  name: string;
  title: number;
  small: number;
  control: number;
  maxWidth: number;
  padding: number;
  form: number;
}

const STEPS: DensityStep[] = [
  {
    width: 1280,
    height: 720,
    name: '720p',
    title: 16,
    small: 12,
    control: 36,
    maxWidth: 1920,
    padding: 24,
    form: 768,
  },
  {
    width: 1920,
    height: 1080,
    name: '1080p',
    title: 18,
    small: 13,
    control: 40,
    maxWidth: 2240,
    padding: 40,
    form: 896,
  },
  {
    width: 2560,
    height: 1440,
    name: '1440p',
    title: 20,
    small: 14,
    control: 44,
    maxWidth: 2560,
    padding: 48,
    form: 896,
  },
  {
    width: 3840,
    height: 2160,
    name: '2160p',
    title: 24,
    small: 16,
    control: 48,
    maxWidth: 2880,
    padding: 64,
    form: 896,
  },
];

test.describe('options 大屏密度矩阵', () => {
  test('概览：字号 / 控件高度 / 内容宽度四档递增且无横向溢出', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({ timeout: 30_000 });

    for (const step of STEPS) {
      await extPage.setViewportSize({ width: step.width, height: step.height });
      await extPage.waitForTimeout(350);
      const m = await extPage.evaluate(() => {
        const dashboard = document.querySelector<HTMLElement>('[data-analytics-dashboard]');
        const title = dashboard?.querySelector('h2');
        const label = dashboard?.querySelector('[data-analytics-kpi] .text-ui-small');
        const nav = document.querySelector<HTMLElement>('nav[aria-label]');
        const main = document.querySelector<HTMLElement>('main');
        return {
          clientWidth: document.documentElement.clientWidth,
          titleSize: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
          labelSize: label ? Number.parseFloat(getComputedStyle(label).fontSize) : 0,
          navHeight: nav ? Math.round(nav.getBoundingClientRect().height) : 0,
          contentWidth: dashboard ? Math.round(dashboard.getBoundingClientRect().width) : 0,
          mainPadding: main ? Number.parseFloat(getComputedStyle(main).paddingLeft) : 0,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });

      expect(m.overflowX, `${step.name} 不应横向溢出`).toBe(false);
      expect(m.titleSize, `${step.name} 概览标题`).toBe(step.title);
      expect(m.labelSize, `${step.name} KPI 标签`).toBe(step.small);
      expect(m.navHeight, `${step.name} 导航控件高度`).toBe(step.control);
      expect(m.mainPadding, `${step.name} 内容内边距`).toBe(step.padding);

      const expected = Math.round(Math.min(m.clientWidth, step.maxWidth) - step.padding * 2);
      expect(m.contentWidth, `${step.name} 概览内容宽度`).toBeGreaterThanOrEqual(expected - 2);
      expect(m.contentWidth, `${step.name} 概览内容宽度`).toBeLessThanOrEqual(expected + 2);
    }
  });

  test('表单 tab：672 → 768 → 896 递增后封顶，且无横向溢出', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'load' });
    await expect(extPage.locator('main').first()).toBeVisible({ timeout: 30_000 });

    for (const step of STEPS) {
      await extPage.setViewportSize({ width: step.width, height: step.height });
      await extPage.waitForTimeout(300);
      const m = await extPage.evaluate(() => {
        const container = document.querySelector<HTMLElement>('main [class*="max-w-2xl"]');
        return {
          width: container ? Math.round(container.getBoundingClientRect().width) : 0,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      expect(m.overflowX, `${step.name} 表单页横向溢出`).toBe(false);
      expect(m.width, `${step.name} 表单容器宽度`).toBe(step.form);
    }
  });
});
