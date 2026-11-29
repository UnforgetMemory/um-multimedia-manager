import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * WCAG 1.4.10 Reflow（AA）：320 CSS px 宽（≈ 400% 缩放）下，内容不得需要**双向滚动**。
 *
 * 现有一轮只测到 390；320 是规范等价的 1280@400% 标尺。数据表格/海报图允许局部
 * 2D 滚动（规范豁免），但**页面本身**不得横向溢出，浮层必须能在视口内操作。
 */
test.describe('WCAG 1.4.10 Reflow @ 320', () => {
  test('电影视图：墙 / 创建对话框 / 详情抽屉在 320px 宽下不需要横向页面滚动', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card').first()).toBeVisible({ timeout: 15_000 });

      const docOverflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(await docOverflow(), '电影墙 320px 无横向页面滚动').toBe(0);

      // 创建对话框：面板必须在视口内，纵向内容可内部滚动到操作按钮
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const create = page.getByRole('dialog', { name: '添加条目' });
      await expect(create).toBeVisible();
      expect(await docOverflow(), '创建对话框 320px 无横向页面滚动').toBe(0);
      const panel = await page.evaluate(() => {
        const node = document.querySelector('[role="dialog"]');
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return {
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          innerWidth: window.innerWidth,
        };
      });
      expect(panel, '对话框面板存在').not.toBeNull();
      expect(panel!.left, '面板不越出左边界').toBeGreaterThanOrEqual(-1);
      expect(panel!.right, '面板不越出右边界').toBeLessThanOrEqual(panel!.innerWidth + 1);

      // 关键操作可达：提交按钮滚动到可见即可点击
      const submit = create.getByRole('button', { name: '创建', exact: true });
      await submit.scrollIntoViewIfNeeded();
      await expect(submit).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(create).toBeHidden();

      // 详情抽屉：320px 下全宽，页面仍无横向滚动
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      expect(await docOverflow(), '详情抽屉 320px 无横向页面滚动').toBe(0);
    } finally {
      teardown(booted);
    }
  });

  test('记录视图：320px 宽下页面不横向滚动，数据表允许容器内滚动', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const metrics = await page.evaluate(() => {
        const table = document.querySelector('.records table');
        const wrapper = table?.parentElement;
        return {
          docOverflow: document.documentElement.scrollWidth - window.innerWidth,
          wrapperScrollable: wrapper ? wrapper.scrollWidth > wrapper.clientWidth : false,
          wrapperOverflowX: wrapper ? getComputedStyle(wrapper).overflowX : '',
          pagerRight: [...document.querySelectorAll('.records button')]
            .filter((button) =>
              /(首页|上一页|下一页|尾页|First|Previous|Next|Last)/.test(button.textContent ?? ''),
            )
            .reduce((max, button) => Math.max(max, button.getBoundingClientRect().right), 0),
          viewport: window.innerWidth,
        };
      });
      expect(metrics.docOverflow, '记录视图 320px 无横向页面滚动').toBe(0);
      expect(['auto', 'scroll'], '数据表在容器内滚动（规范豁免）').toContain(
        metrics.wrapperOverflowX,
      );
      // 320：分页必须换行且每行居中（末行不悬空）
      expect(
        await page
          .locator('.records nav[aria-label]')
          .evaluate((el) => getComputedStyle(el).justifyContent),
        '320 下分页换行居中',
      ).toBe('center');
      expect(metrics.wrapperScrollable, '数据表确有容器内滚动能力').toBe(true);
      expect(metrics.pagerRight, '分页不越出视口').toBeLessThanOrEqual(metrics.viewport + 1);

      // 横向溢出时：滚动容器可键盘聚焦（WCAG 2.1.1）+ 有可访问名称 + 右侧渐隐提示
      const scroller = page.locator('[data-ui-table-scroll]');
      await expect(scroller, '窄屏表格滚动区可聚焦').toHaveAttribute('tabindex', '0');
      await expect(scroller, '窄屏表格滚动区为 region').toHaveAttribute('role', 'region');
      expect(await scroller.getAttribute('aria-label')).toContain('可横向滚动');
      const fade = page.locator('[data-ui-table-scroll-fade]');
      await expect(fade, '右侧渐隐提示可见').toBeVisible();
      await scroller.focus();
      await page.keyboard.press('ArrowRight');
      await expect
        .poll(() => scroller.evaluate((el) => el.scrollLeft), { timeout: 2_000 })
        .toBeGreaterThan(0);
      // 键盘可滚（上面 ArrowRight 已改动 scrollLeft）；滚到尾部后提示应消失
      await scroller.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
      });
      await expect(fade, '滚到尾部后提示消失').toHaveCount(0);

      // 宽视口：不再溢出 ⇒ 不进入 Tab 序列、无提示
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(300);
      await expect(scroller, '宽屏不回加 tabindex').not.toHaveAttribute('tabindex', '0');
      await expect(fade).toHaveCount(0);
    } finally {
      teardown(booted);
    }
  });
});
