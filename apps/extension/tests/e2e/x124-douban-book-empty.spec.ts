import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures/extension-harness';
import { openDoubanFixturePage, type DoubanFixtureRule } from './fixtures/douban-crawl-fixtures';

/**
 * X124 — Douban book-authors **空态** 接入 @umm/web-ui 的 UiEmptyState。
 *
 * 为什么单独成 spec：x27b 已接近尺寸门禁（≤600 行）；空态断言依赖「清空 grid-view 的夹具变换」，
 * 与其它 book 页的正常数据路径相互独立。断言同时验证 Shadow CSS 通道对第二个原语生效
 * （py-20 内边距 / text-xl 字级 / text-center 都来自 web-ui 产物）。
 */

const OVERLAY = '#umm-douban-overlay';
const BA_URL = 'https://book.douban.com/people/renji/authors';
const BA_RULE: DoubanFixtureRule = {
  host: 'book.douban.com',
  match: '/people/renji/authors',
  fixture: 'book-authors',
};

const openFixture = (ctx: BrowserContext, rule: DoubanFixtureRule, url: string): Promise<Page> =>
  openDoubanFixturePage(ctx, rule, url, { shell: 'umm-douban-overlay' });

/** 清空 book-authors 的 grid-view 内部（均衡 div 扫描），用于验证空态。 */
function emptyAuthorsGrid(html: string): string {
  const marker = '<div class="grid-view">';
  const start = html.indexOf(marker);
  if (start < 0) return html;
  let depth = 1;
  let cursor = start + marker.length;
  while (depth > 0 && cursor < html.length) {
    const nextOpen = html.indexOf('<div', cursor);
    const nextClose = html.indexOf('</div>', cursor);
    if (nextClose < 0) return html;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      cursor = nextOpen + 4;
    } else {
      depth -= 1;
      cursor = nextClose + 6;
      if (depth === 0) return html.slice(0, start + marker.length) + '</div>' + html.slice(cursor);
    }
  }
  return html;
}

const BA_EMPTY_RULE: DoubanFixtureRule = { ...BA_RULE, transform: emptyAuthorsGrid };

// ==================== book-authors 空态（web-ui UiEmptyState） ====================

test.describe('douban book-authors 空态（web-ui UiEmptyState）', () => {
  test('无作者时渲染 web-ui 空态且不再渲染卡片（Shadow CSS 通道生效）', async ({ extContext }) => {
    const page = await openFixture(extContext, BA_EMPTY_RULE, BA_URL);
    const empty = page.locator(`${OVERLAY} [data-empty-root]`);
    await expect(empty).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(`${OVERLAY} .umm-authors-card`)).toHaveCount(0);

    // 模板由 web-ui EmptyState 渲染：标题字级来自 shadow CSS（text-xl = 20px），
    // 未注入样式通道时会退回浏览器默认 16px —— 这条断言同时证明通道对第二个原语生效。
    const title = empty.locator('> div').first();
    await expect(title).toHaveText(/./);
    const style = await title.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        fontSize: Number.parseFloat(computed.fontSize),
        inheritedFontSize: Number.parseFloat(
          getComputedStyle(el.closest('[data-empty-root]') ?? el).fontSize,
        ),
        textAlign: getComputedStyle(el.parentElement ?? el).textAlign,
        paddingTop: Number.parseFloat(
          getComputedStyle(el.closest('[data-empty-root]') ?? el).paddingTop,
        ),
      };
    });
    // 证明 Shadow CSS 通道给第二个原语生效：px-6/py-20 的内边距 + text-xl 的字级放大 +
    // 容器 text-center（未注入 utilities 时这些全部为 UA 默认值）。
    expect(style.paddingTop).toBeGreaterThanOrEqual(48);
    expect(style.fontSize).toBeGreaterThan(style.inheritedFontSize + 3);
    expect(style.textAlign).toBe('center');
  });
});
