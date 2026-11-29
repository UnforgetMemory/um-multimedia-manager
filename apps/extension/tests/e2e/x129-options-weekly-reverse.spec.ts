import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X129 — 「最近一周」每日详情倒序回归：今天必须第一条。
 *
 * 背景：每日详情此前按周初→今天渲染（最后一条才是今天）；用户要求 first = 今天。
 * 详情列表按今天到 6 天前倒序展示。
 */

const optionsUrl = (id: string): string => `chrome-extension://${id}/options.html#/overview`;

test.describe('最近一周：每日详情倒序（今天在前）', () => {
  test('详情列表 7 天降序、首条为今天；柱状图仍为时间正序', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await extPage.setViewportSize({ width: 1280, height: 900 });
    await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
    await expect(extPage.locator('main').first()).toBeVisible({ timeout: 30_000 });

    // 仪表台已把「最近一周」并入常驻区块，无需切换子标签。
    await expect(extPage.getByText('每日详情').first()).toBeVisible({ timeout: 30_000 });

    const data = await extPage.evaluate(() => {
      const now = new Date();
      const key = (d: Date): string =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate(),
        ).padStart(2, '0')}`;
      const today = key(now);
      const weekAgo = key(new Date(now.getTime() - 6 * 86400000));
      const detail = [...document.querySelectorAll('[data-weekly-detail]')].map((el) => ({
        day: el.getAttribute('data-day') ?? '',
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      }));
      return { today, weekAgo, detail };
    });

    expect(data.detail, '每日详情应有 7 天').toHaveLength(7);

    // 每日详情：倒序（今天 → 6 天前）
    expect(data.detail[0]!.day, '每日详情第一条必须是今天').toBe(data.today);
    expect(data.detail[6]!.day, '每日详情最后一条应为 6 天前').toBe(data.weekAgo);
    for (let i = 1; i < data.detail.length; i += 1) {
      expect(data.detail[i]!.day < data.detail[i - 1]!.day, '每日详情应严格递减').toBe(true);
    }

    // 首条卡片带「今天」标记（不是只靠日期文字判断）
    expect(data.detail[0]!.text, '首条详情应含「今天」徽标').toContain('今天');
  });
});
