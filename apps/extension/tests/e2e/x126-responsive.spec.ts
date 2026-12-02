import { expect, setStoredLanguage, test } from './fixtures/extension-harness';

/**
 * X126 — options / popup 跨断点自适应回归。
 *
 * 覆盖 320 / 390 / 768 / 1280 四档（含 6 个 options tab）：
 * - 页面无横向溢出（长表格/热力图允许在自身滚动容器内横滚）；
 * - 顶部导航按钮不换行、不竖排文字；
 * - 320px 时顶栏两行（品牌行 + 导航行），当前 tab 自动滚入可见区域；
 * - popup 在 600×400 下无溢出且 CTA 完整可见。
 */

const optionsUrl = (id: string, tab: string): string =>
  `chrome-extension://${id}/options.html#/${tab}`;

const PAGE_ANCHORS: Record<string, string> = {
  overview: '概览',
  rating: '选择平台',
  linked: '选择平台',
  sync: 'WebDAV',
  appearance: '主题',
  settings: 'NeoDB',
};
const WIDTHS = [320, 390, 768, 1280] as const;
const ROUTES = Object.keys(PAGE_ANCHORS);

test.describe('options / popup 跨断点自适应', () => {
  test('四档宽度 × 六个 tab：无横向溢出、导航不换行、灵动岛不越界', async ({
    extPage,
    extensionId,
  }) => {
    test.setTimeout(300_000);
    await setStoredLanguage(extPage, 'zh-CN');
    const issues: string[] = [];
    for (const width of WIDTHS) {
      await extPage.setViewportSize({ width, height: 800 });
      for (const route of ROUTES) {
        await extPage.goto(optionsUrl(extensionId, route), { waitUntil: 'load' });
        // 内容为异步子页；等主内容区挂载 + 一点渲染时间即可（几何断言不依赖具体文案）。
        await expect(extPage.locator('main').first()).toBeVisible({ timeout: 10_000 });
        await extPage.waitForTimeout(500);
        const m = await extPage.evaluate(() => {
          const de = document.documentElement;
          const nav = document.querySelector('nav[aria-label]');
          const navButtons = [...(nav?.querySelectorAll('button') ?? [])];
          const wrapped = navButtons.filter((b) => b.scrollHeight > b.clientHeight + 1).length;
          const island = document.querySelector('[data-umm-nav-island]');
          const ir = island?.getBoundingClientRect() ?? null;
          const footer = document.querySelector('[data-umm-footer]');
          const footerLinks = [...(footer?.querySelectorAll('a') ?? [])].map((a) =>
            a.getAttribute('href'),
          );
          return {
            overflowX: de.scrollWidth > window.innerWidth + 1,
            wrapped,
            navCount: navButtons.length,
            island: ir
              ? {
                  left: Math.round(ir.left),
                  right: Math.round(ir.right),
                  bottom: Math.round(ir.bottom),
                }
              : null,
            navScrollable: nav
              ? (nav.parentElement?.scrollWidth ?? 0) > (nav.parentElement?.clientWidth ?? 0) + 1
              : false,
            footerPresent: !!footer,
            footerLinks,
            footerText: (footer?.textContent ?? '').trim(),
          };
        });
        if (m.overflowX) issues.push(`${width}px/${route}: 页面横向溢出`);
        if (m.navCount > 0 && m.wrapped > 0) issues.push(`${width}px/${route}: 导航文字换行`);
        if (
          !m.island ||
          m.island.left < -1 ||
          m.island.right > width + 1 ||
          m.island.bottom > 800 + 1
        ) {
          issues.push(`${width}px/${route}: 灵动岛越界 ${JSON.stringify(m.island)}`);
        }
        if (!m.footerPresent) issues.push(`${width}px/${route}: 缺底部 footer`);
        if (
          !m.footerLinks.some((href) => (href ?? '').includes('github.com/UnforgetMemory')) ||
          !m.footerLinks.some((href) => (href ?? '').includes('ko-fi.com/unforgetmemory'))
        ) {
          issues.push(`${width}px/${route}: footer 缺 GitHub/Ko-fi 链接`);
        }
        if (width === 320 && !m.navScrollable) {
          issues.push(`320px/${route}: 灵动岛导航应可横向滚动`);
        }
      }
    }
    expect(issues, `断点问题：\n${issues.join('\n')}`).toEqual([]);
  });

  test('320px：当前 tab 自动滚入导航可见区域', async ({ extPage, extensionId }) => {
    await extPage.setViewportSize({ width: 320, height: 800 });
    await extPage.goto(optionsUrl(extensionId, 'overview'), { waitUntil: 'load' });
    await expect(extPage.locator('nav[aria-label]')).toBeVisible({ timeout: 30_000 });
    await extPage.locator('nav[aria-label] button').last().scrollIntoViewIfNeeded();
    await extPage.locator('nav[aria-label] button').last().click();
    await expect(extPage).toHaveURL(/#\/settings/);
    await extPage.waitForTimeout(500);

    const visible = await extPage.evaluate(() => {
      const nav = document.querySelector('nav[aria-label]');
      const scroller = nav?.parentElement;
      const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!nav || !scroller || !active) return null;
      const s = scroller.getBoundingClientRect();
      const a = active.getBoundingClientRect();
      return {
        inView: a.left >= s.left - 2 && a.right <= s.right + 2,
        scrollable: scroller.scrollWidth > scroller.clientWidth + 1,
      };
    });
    expect(visible, '应能取到导航/当前项').not.toBeNull();
    expect(visible!.scrollable, '窄屏导航应为横向滚动容器').toBe(true);
    expect(visible!.inView, '当前 tab 应自动滚入可见区域').toBe(true);
  });

  test('popup：600×400 无横向溢出且 CTA 完整可见', async ({ extContext, extensionId }) => {
    const popup = await extContext.newPage();
    try {
      await popup.setViewportSize({ width: 600, height: 400 });
      await popup.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'load' });
      await popup.waitForTimeout(900);
      const info = await popup.evaluate(() => {
        const cta = [...document.querySelectorAll('button')].find((b) =>
          /管理面板|Management Panel/.test(b.textContent || ''),
        );
        const r = cta?.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          bodyOverflowY: getComputedStyle(document.body).overflowY,
          frame: {
            html: {
              width: Math.round(document.documentElement.getBoundingClientRect().width),
              height: Math.round(document.documentElement.getBoundingClientRect().height),
            },
            body: {
              width: Math.round(document.body.getBoundingClientRect().width),
              height: Math.round(document.body.getBoundingClientRect().height),
            },
            app: {
              width: Math.round(document.querySelector('#app')?.getBoundingClientRect().width ?? 0),
              height: Math.round(
                document.querySelector('#app')?.getBoundingClientRect().height ?? 0,
              ),
            },
          },
          scroller: (() => {
            const el = document.querySelector('.overflow-y-auto');
            return el ? { scrollable: el.scrollHeight > el.clientHeight } : null;
          })(),
          ctaInsideScroller: (() => {
            const scroller = document.querySelector('.overflow-y-auto');
            return scroller && cta ? scroller.contains(cta) : null;
          })(),
          cta: r
            ? {
                left: Math.round(r.left),
                right: Math.round(r.right),
                top: Math.round(r.top),
                bottom: Math.round(r.bottom),
                inView:
                  r.top >= 0 &&
                  r.bottom <= window.innerHeight &&
                  r.left >= 0 &&
                  r.right <= window.innerWidth,
              }
            : null,
        };
      });
      expect(info.overflowX, 'popup 不应横向溢出').toBe(false);
      expect(info.bodyOverflowY, 'popup 根页面不应自行滚动').toBe('hidden');
      expect(info.frame.html, 'popup html 应保持固定 600×400').toEqual({ width: 600, height: 400 });
      expect(info.frame.body, 'popup body 应填满固定窗口').toEqual({ width: 600, height: 400 });
      expect(info.frame.app, 'popup #app 应填满固定窗口').toEqual({ width: 600, height: 400 });
      expect(info.cta, 'popup 应有管理面板 CTA').not.toBeNull();
      expect(info.cta!.inView, 'CTA 应完整在视口内').toBe(true);
      // 内容高于 400px 画布时必须由卡片区内部滚动，CTA 固定在底栏（否则矮内容多的用户看不到出口）
      expect(info.ctaInsideScroller, 'CTA 不应在滚动区内').toBe(false);
      expect(info.scroller?.scrollable, '卡片区应是滚动容器').toBe(true);
    } finally {
      await popup.close();
    }
  });
});
