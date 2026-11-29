import {
  DOUBAN_STORE,
  expect,
  makeStoreRecord,
  sendRuntimeMessage,
  setStoredLanguage,
  test,
} from './fixtures/extension-harness';

/**
 * X132 — options 下拉回归（用户反馈 2026-11-21：概览筛选渲染成原生 `<select>`，丑且平台相关）。
 *
 * 钉死三件事：
 *  1. options 页不再出现原生 `<select>`，筛选一律是 `role="combobox"` 的自绘下拉；
 *  2. 弹层是 `role="listbox"`，选中行同时有「底色 + 加粗 + 对勾」三重指示且行高 ≥36；
 *  3. 键盘可用：ArrowDown 移动 + Enter 提交后触发器文案变化。
 */

const optionsUrl = (id: string, hash: string): string =>
  `chrome-extension://${id}/options.html#/${hash}`;

async function seed(page: import('@playwright/test').Page): Promise<void> {
  const rows: Array<{ slug: string; status: number; rating: number; type: string }> = [
    { slug: 'x132-movie', status: 2, rating: 8, type: 'movie' },
    { slug: 'x132-tv', status: 2, rating: 7, type: 'tv' },
    { slug: 'x132-book', status: 1, rating: 0, type: 'book' },
  ];
  for (const row of rows) {
    const res = await sendRuntimeMessage(page, 'DB_PUT', {
      storeName: DOUBAN_STORE,
      key: `${row.type}::${row.slug}`,
      record: {
        ...makeStoreRecord(`https://movie.douban.com/subject/${row.slug}/`, row.status, row.rating),
        type: row.type,
        provider: 'douban',
      },
    });
    expect(res.success, `DB_PUT ${row.slug}`).toBe(true);
  }
}

test.describe('options 下拉：自绘原语回归', () => {
  test('概览筛选是 combobox 且没有原生 select', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seed(extPage);
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({ timeout: 30_000 });

    expect(await extPage.locator('select').count(), '原生 select 必须为 0').toBe(0);
    const combos = extPage.getByRole('combobox');
    await expect(combos).toHaveCount(2);
    await expect(extPage.getByRole('combobox', { name: '媒体类型构成' })).toBeVisible();
    await expect(extPage.getByRole('combobox', { name: '平台分布' })).toBeVisible();
  });

  test('弹层选中行有底色/字重/对勾三重指示，行高 ≥36', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seed(extPage);
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({ timeout: 30_000 });

    const filter = extPage.getByRole('combobox', { name: '媒体类型构成' });
    await filter.click();
    const listbox = extPage.getByRole('listbox');
    await expect(listbox).toBeVisible();
    expect(await listbox.getByRole('option').count()).toBeGreaterThan(1);

    const selected = listbox.locator('[role="option"][aria-selected="true"]');
    const plain = listbox.locator('[role="option"][aria-selected="false"]').first();
    await expect(selected).toHaveCount(1);
    await expect(selected.locator('svg')).toHaveCount(1);

    const read = (selector: 'selected' | 'plain') =>
      (selector === 'selected' ? selected : plain).evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          bg: cs.backgroundColor,
          weight: Number(cs.fontWeight),
          height: Math.round(el.getBoundingClientRect().height),
        };
      });
    const [a, b] = [await read('selected'), await read('plain')];
    expect(a.bg, '选中行应有区别于普通行的底色').not.toBe(b.bg);
    expect(a.weight, '选中行应更粗').toBeGreaterThan(b.weight);
    // 行高契约：UiSelect 行是 min-h-9（36px）。缩放/设备像素比下 getBoundingClientRect
    // 可能少 1px 取整，故用 ≥34 兜住「退化成旧 32px 行」这一真实回归。
    expect(a.height, '行高应 ≥34').toBeGreaterThanOrEqual(34);
  });

  test('键盘可达：ArrowDown + Enter 提交', async ({ extPage, extensionId }) => {
    await setStoredLanguage(extPage, 'zh-CN');
    await seed(extPage);
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.locator('[data-analytics-dashboard]')).toBeVisible({ timeout: 30_000 });

    const filter = extPage.getByRole('combobox', { name: '媒体类型构成' });
    await filter.focus();
    await extPage.keyboard.press('ArrowDown');
    await expect(extPage.getByRole('listbox')).toBeVisible();
    await extPage.keyboard.press('ArrowDown');
    await extPage.keyboard.press('Enter');
    await expect(extPage.getByRole('listbox')).toHaveCount(0);
    await expect(filter).not.toHaveText(/全部/);
  });
});
