import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 分页边界：`下一页` 的判据必须基于「总条数」而不是「本页拿满 50 条」。
 *
 * 历史 bug：总数恰为整页（如 50 条）时最后一页仍启用下一页，点进去会翻到「第 2 / 1 页」
 * 这种矛盾页码（真实数据下是一页空白）。这里用确定性假数据把边界钉死。
 */
const PAGE_SIZE = 50;

function fakeEntries(count: number): Array<{ key: string; record: Record<string, unknown> }> {
  return Array.from({ length: count }, (_, index) => ({
    key: `movie::${1000 + index}`,
    record: {
      url: `https://example.test/${index}`,
      status: 2,
      rating: 8,
      comment: '',
      updatedAt: '2026-10-01T00:00:00.000Z',
      linkedIds: {},
    },
  }));
}

test.describe('分页边界', () => {
  test('总数恰为整页：下一页/尾页禁用，页码不超过总页数', async ({ page }) => {
    const booted = await boot('records');
    try {
      // 把所有数据面替换成「单库、恰 50 条」的确定性数据
      await page.route('**/api/stores**', (route) =>
        route.fulfill({ json: { stores: [{ store: 'exact_movie', count: PAGE_SIZE }] } }),
      );
      await page.route('**/api/records**', (route) =>
        route.fulfill({ json: { entries: fakeEntries(PAGE_SIZE), total: PAGE_SIZE } }),
      );
      await page.route('**/api/media**', (route) =>
        route.fulfill({ json: { entries: [], total: 0 } }),
      );
      await page.route('**/api/marks**', (route) => route.fulfill({ json: { marks: [] } }));

      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr'), '一页 50 行').toHaveCount(PAGE_SIZE);

      const pager = page.locator('.records nav[aria-label="分页"]');
      await expect(pager).toContainText('第 1 / 1 页');
      const buttons = await pager.locator('button').evaluateAll((list) =>
        list.map((button) => ({
          text: button.textContent?.trim() ?? '',
          disabled: (button as HTMLButtonElement).disabled,
        })),
      );
      const byText = Object.fromEntries(buttons.map((button) => [button.text, button.disabled]));
      expect(byText['上一页'], '第一页禁用上一页').toBe(true);
      expect(byText['下一页'], '总数只有一页时禁用下一页（曾错误启用）').toBe(true);
      expect(byText['尾页'], '单页时禁用尾页').toBe(true);
    } finally {
      teardown(booted);
    }
  });

  test('最后一页不足整页：下一页禁用、尾页禁用，页码停在总页数', async ({ page }) => {
    const booted = await boot('records');
    try {
      const total = PAGE_SIZE + 3; // 53 条 → 2 页，第 2 页 3 行
      await page.route('**/api/stores**', (route) =>
        route.fulfill({ json: { stores: [{ store: 'tail_movie', count: total }] } }),
      );
      await page.route('**/api/records**', (route) => {
        const url = new URL(route.request().url());
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const remain = Math.max(0, total - offset);
        route.fulfill({
          json: { entries: fakeEntries(Math.min(PAGE_SIZE, remain)), total },
        });
      });
      await page.route('**/api/media**', (route) =>
        route.fulfill({ json: { entries: [], total: 0 } }),
      );
      await page.route('**/api/marks**', (route) => route.fulfill({ json: { marks: [] } }));

      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr'), '第一页满 50 行').toHaveCount(
        PAGE_SIZE,
      );

      const pager = page.locator('.records nav[aria-label="分页"]');
      await expect(pager).toContainText('第 1 / 2 页');
      // 读屏播报的「条数」必须与可见条数同口径（53 条总数，而不是本页 50 行）
      const liveCount = page.locator('.records [aria-live="polite"].sr-only');
      await expect(liveCount).toContainText('共 53 条记录');
      await expect(page.locator('.records .filters')).toContainText('53 条');
      await pager.getByRole('button', { name: '下一页' }).click();
      await expect(page.locator('.records table tbody tr'), '第二页只有 3 行').toHaveCount(3);
      await expect(pager, '页码停在总页数').toContainText('第 2 / 2 页');
      await expect(pager.getByRole('button', { name: '下一页' })).toBeDisabled();
      await expect(pager.getByRole('button', { name: '尾页' })).toBeDisabled();

      // 跳至页码：53 条 2 页 → 输入 1 + Enter 回第 1 页；输入 99 → 夹到第 2 页
      const jump = pager.getByLabel('跳至页码');
      await expect(jump, '多页时出现跳至页码输入').toBeVisible();
      await expect(jump, '输入框初值=当前页').toHaveValue('2');
      await jump.fill('1');
      await jump.press('Enter');
      await expect(page.locator('.records table tbody tr'), '跳回第 1 页 50 行').toHaveCount(
        PAGE_SIZE,
        { timeout: 15_000 },
      );
      await expect(pager).toContainText('第 1 / 2 页');
      await jump.fill('99');
      await jump.press('Enter');
      await expect(page.locator('.records table tbody tr'), '越界夹到最后一页 3 行').toHaveCount(
        3,
        {
          timeout: 15_000,
        },
      );
      await expect(pager).toContainText('第 2 / 2 页');
    } finally {
      teardown(booted);
    }
  });

  test('筛选后「N 条」与页数以过滤结果为准（不是整库总数）', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr'), '种子 3 行').toHaveCount(3);
      const pager = page.locator('.records nav[aria-label="分页"]');
      const countLabel = page.locator('.records .filters');
      await expect(countLabel, '未筛选显示全量 3 条').toContainText('3 条');
      await expect(pager).toContainText('第 1 / 1 页');

      // 状态 = 看过（种子只有 1 条）
      const statusCombo = page.locator('.records .filters [role="combobox"]').first();
      await statusCombo.click();
      await page.locator('[role="listbox"] [role="option"]').filter({ hasText: '看过' }).click();
      await page.waitForTimeout(500);
      await expect(page.locator('.records table tbody tr'), '筛选后 1 行').toHaveCount(1);
      await expect(countLabel, '条数按过滤结果').toContainText('1 条');
      await expect(pager, '页数按过滤结果').toContainText('第 1 / 1 页');
      await expect(
        pager.getByRole('button', { name: '下一页' }),
        '过滤结果不足一页',
      ).toBeDisabled();
    } finally {
      teardown(booted);
    }
  });

  test('数据变少导致当前页越界：自动回到最后一个有数据的页', async ({ page }) => {
    const booted = await boot('records');
    try {
      let shrunk = false;
      const page0 = fakeEntries(PAGE_SIZE);
      const small = fakeEntries(2);
      await page.route('**/api/stores**', (route) =>
        route.fulfill({
          json: { stores: [{ store: 'shrink_movie', count: shrunk ? 2 : 200 }] },
        }),
      );
      await page.route('**/api/records**', (route) => {
        const url = new URL(route.request().url());
        const offset = Number(url.searchParams.get('offset') ?? 0);
        if (shrunk) {
          // 服务端真实现状：只剩 2 条，越界偏移返回空页（与 /api/records 的 LIMIT/OFFSET 语义一致）
          route.fulfill({ json: { entries: small.slice(offset), total: 2 } });
          return;
        }
        route.fulfill({
          json: {
            entries: page0.map((entry, index) => ({
              ...entry,
              key: `movie::${2000 + offset + index}`,
            })),
            total: 200,
          },
        });
      });
      await page.route('**/api/media**', (route) =>
        route.fulfill({ json: { entries: [], total: 0 } }),
      );
      await page.route('**/api/marks**', (route) => route.fulfill({ json: { marks: [] } }));

      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('button[data-view="records"]').click();
      const pager = page.locator('.records nav[aria-label="分页"]');
      await expect(pager).toContainText('第 1 / 4 页');

      // 翻到第 3 页（此时数据仍声称 200 条）
      await pager.getByRole('button', { name: '下一页' }).click();
      await expect(pager).toContainText('第 2 / 4 页');
      await pager.getByRole('button', { name: '下一页' }).click();
      await expect(pager).toContainText('第 3 / 4 页');

      // 外部 sync 删行：服务端只剩 2 条；再翻页 → 当前偏移越界
      shrunk = true;
      await pager.getByRole('button', { name: '下一页' }).click();
      await expect(page.locator('.records table tbody tr'), '自动回到有数据的页').toHaveCount(2);
      await expect(pager, '页码与数据一致').toContainText('第 1 / 1 页');
      await expect(pager, '条数与数据一致').toBeVisible();
      // 不再出现误导性的「该库暂无记录」
      await expect(page.locator('.records table tbody td[colspan]')).toHaveCount(0);
    } finally {
      teardown(booted);
    }
  });

  test('电影墙分页：超过单页（200）时提供「加载更多」并能逐页追加', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const TOTAL = 250;
      const mediaEntry = (index: number) => ({
        media: {
          id: `m${index}`,
          kind: 'movie',
          title: `测试电影 ${index}`,
          originalTitle: '',
          year: 2000 + (index % 20),
          status: index % 3 === 0 ? 2 : 1,
          rating: (index % 10) + 1,
          runtime: 100,
          posterUrl: null,
        },
        links: [],
        marks: [],
      });
      await page.route('**/api/media**', (route) => {
        const url = new URL(route.request().url());
        const offset = Number(url.searchParams.get('offset') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 200);
        const count = Math.max(0, Math.min(limit, TOTAL - offset));
        route.fulfill({
          json: {
            entries: Array.from({ length: count }, (_, i) => mediaEntry(offset + i)),
            total: TOTAL,
          },
        });
      });
      await page.route('**/api/marks**', (route) => route.fulfill({ json: { marks: [] } }));

      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      // 首屏 200 张 + 「加载更多（已显示 200 / 250）」
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(200, { timeout: 15_000 });
      const more = page.getByRole('button', { name: /加载更多/ });
      await expect(more, '超过单页时给出加载更多').toBeVisible();
      await expect(more).toContainText('200 / 250');

      await more.click();
      await expect(page.locator('.mv-wall .mv-card'), '追加后共 250 张').toHaveCount(TOTAL, {
        timeout: 15_000,
      });
      await expect(more, '加载完隐藏按钮').toHaveCount(0);
    } finally {
      teardown(booted);
    }
  });
});
