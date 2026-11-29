import { test, expect } from '@playwright/test';
import { boot, teardown, setLocale, expectNoOverflow } from './ui-probe-helpers';

/**
 * 三语布局不溢出（zh-CN / zh-TW / en × 桌面 1440 / 窄屏 390）。
 *
 * 英文文案通常比中文长 30~50%：顶栏（品牌 + 三个导航胶囊 + 语言/主题两个下拉 + 健康徽标）
 * 与工具栏（搜索/分段/两个下拉/两个按钮）最先被撑破；此前溢出检查只在中文下标跑过。
 * 除整页横向溢出外，还逐个检查「工具栏/顶栏」的行内子项是否越出视口。
 */
const LOCALES = ['zh-CN', 'zh-TW', 'en'] as const;

/** 行内直接文本元素：内容宽度不得超出自身盒子（被裁切或外溢都算）。 */
/** 控件文案里的 CJK：英文界面如果出现说明有硬编码中文文案（数据值不在扫描范围）。 */
async function collectCjkControls(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const SCOPE =
      '.topbar, .mv-toolbar, .mv-hero, .records .filters, .records thead, .records .pager';
    const offenders: string[] = [];
    for (const scope of document.querySelectorAll(SCOPE)) {
      for (const el of scope.querySelectorAll('button, label, th, h1, h2, h3, a, span')) {
        if (el.closest('td') || el.closest('[data-mark-filter]')) continue;
        const text = (el.textContent ?? '').trim();
        if (!text) continue;
        if (/[\u4e00-\u9fff]/.test(text)) {
          offenders.push(`${el.tagName.toLowerCase()} "${text.slice(0, 16)}"`);
        }
      }
    }
    return offenders;
  });
}

async function collectClippedText(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const rows = [
      ...document.querySelectorAll('.topbar, .mv-toolbar, .mv-hero-stats, .mv-actions'),
    ];
    const offenders: string[] = [];
    for (const row of rows) {
      for (const el of row.querySelectorAll('a, button, span, b, strong')) {
        const ownText = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim());
        if (ownText.length === 0) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
          offenders.push(
            `${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ')[0]} "${el.textContent?.trim().slice(0, 18)}" ${el.scrollWidth}>${el.clientWidth}`,
          );
        }
      }
    }
    return offenders;
  });
}

async function collectRowOverflow(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const viewport = window.innerWidth;
    const rows = [...document.querySelectorAll('.topbar, .mv-toolbar, .mv-hero-stats')];
    const offenders: string[] = [];
    for (const row of rows) {
      const rowRect = row.getBoundingClientRect();
      if (rowRect.width === 0) continue;
      for (const child of [...row.children]) {
        const rect = child.getBoundingClientRect();
        if (rect.width === 0) continue;
        const label = `${row.className.split(' ')[0]} > ${child.tagName.toLowerCase()}.${(child.className || '').toString().split(' ')[0]}`;
        if (rect.right > viewport + 1 || rect.left < -1) {
          offenders.push(`${label} (right=${Math.round(rect.right)}, viewport=${viewport})`);
        }
      }
    }
    return offenders;
  });
}

test.describe('三语布局', () => {
  test('三语 × 桌面/窄屏：整页与工具栏均不横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      for (const locale of LOCALES) {
        await setLocale(page, locale);
        await page.waitForTimeout(250);

        // 桌面 1440
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(200);
        await expectNoOverflow(page);
        const desktop = await collectRowOverflow(page);
        expect(desktop, `${locale} 桌面：顶栏/工具栏子项越界`).toEqual([]);

        // 窄屏 390：英文最容易在这里出问题
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(300);
        await expectNoOverflow(page);
        const mobile = await collectRowOverflow(page);
        expect(mobile, `${locale} 窄屏：顶栏/工具栏子项越界`).toEqual([]);

        // 文字不得被裁切/溢出（三语长度差最容易在这里暴露）
        const clipped = await collectClippedText(page);
        expect(clipped, `${locale} 窄屏：文字被裁切或外溢`).toEqual([]);
        // 三语切换后主标题/统计标签仍是完整文本（不是残留上一语言）
        const heroText = await page
          .locator('.mv-hero h1, .mv-hero-title, h1')
          .first()
          .textContent();
        expect(heroText?.trim().length ?? 0, `${locale} 主标题非空`).toBeGreaterThan(0);
      }
      // 英文界面：控件文案不得泄漏中文（发现过库组件默认中文标签泄漏到英文 UI）
      await setLocale(page, 'en');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(300);
      const cjkMovies = await collectCjkControls(page);
      expect(cjkMovies, '英文界面不得泄漏中文控件文案（电影视图）').toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});

test('英文记录视图：分页 First/Last 本地化，切回中文为「首页/尾页」', async ({ page }) => {
  const booted = await boot('records');
  try {
    await page.goto(booted.base, { waitUntil: 'networkidle' });
    await setLocale(page, 'en');
    await page.locator('button[data-view="records"]').click();
    await expect(page.locator('.records table tbody tr').first()).toBeVisible({ timeout: 15_000 });

    await expect(page.getByRole('button', { name: 'First', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Last', exact: true })).toBeVisible();
    const cjk = await collectCjkControls(page);
    expect(cjk, '英文界面不得泄漏中文控件文案（记录视图）').toEqual([]);

    // 窄屏：表格列比卡片宽，必须包在横向滚动容器里（内容可达，而不是被裁掉）
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const tableScroll = await page.evaluate(() => {
      const table = document.querySelector('.records table');
      const wrapper = table?.parentElement ?? null;
      if (!wrapper) return null;
      const style = getComputedStyle(wrapper);
      const pager = [...document.querySelectorAll('.records button')].filter((btn) =>
        /^(首页|前一页|尾页|上一页|下一页|First|Previous|Next|Last)$/.test(
          btn.textContent?.trim() ?? '',
        ),
      );
      return {
        overflowX: style.overflowX,
        scrollWidth: wrapper.scrollWidth,
        clientWidth: wrapper.clientWidth,
        documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
        pagerOutOfView: pager.filter(
          (btn) => btn.getBoundingClientRect().right > window.innerWidth + 1,
        ).length,
      };
    });
    expect(tableScroll, '记录表存在').not.toBeNull();
    expect(['auto', 'scroll'], '窄屏表格必须横向可滚动').toContain(tableScroll?.overflowX);
    expect(
      (tableScroll?.scrollWidth ?? 0) > (tableScroll?.clientWidth ?? 0),
      '表格内容确实超出卡片宽',
    ).toBe(true);
    expect(tableScroll?.documentOverflow, '横向滚动限制在表格容器内，不撑破页面').toBe(0);
    expect(tableScroll?.pagerOutOfView, '分页按钮不越出视口').toBe(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);

    // 切回中文：同一组按钮必须变成中文（本地化双向都成立）
    await setLocale(page, 'zh-CN');
    await expect(page.getByRole('button', { name: '首页', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '尾页', exact: true })).toBeVisible();
  } finally {
    teardown(booted);
  }
});
