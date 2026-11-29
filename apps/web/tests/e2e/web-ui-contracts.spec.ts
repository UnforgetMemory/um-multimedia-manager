/**
 * 原语契约（几何 / 组合框 / 数据表）：同一行控件同高 36、圆角与动效只用令牌、
 * UiSelect 的 ARIA combobox 语义与分层 Escape、UiTable 行表头与分页语义。
 * 数据/端口编排见 `ui-probe-helpers.ts`。
 */
import { test, expect } from '@playwright/test';
import {
  boot,
  teardown,
  setTheme,
  tabTrail,
  expectBrandRings,
  expectNoOverflow,
  closeMediaFilters,
  openMediaFilters,
} from './ui-probe-helpers';

/** 控件字体检查：不得回落到 UA 默认（Arial/Times）——无 preflight 时必须显式 [font-family:inherit]。 */
async function expectNoUaFont(page: import('@playwright/test').Page): Promise<void> {
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, select, textarea')]
      .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 40),
        ff: getComputedStyle(el).fontFamily,
      }))
      .filter((row) => /^\s*(Arial|Times New Roman|Times)/i.test(row.ff)),
  );
  expect(offenders, `控件回落 UA 字体：${JSON.stringify(offenders.slice(0, 4))}`).toEqual([]);
}

test.describe('控件几何契约', () => {
  test('同一行控件同高（36），圆角与动效只用令牌', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await openMediaFilters(page);

      // 1) 电影筛选行：所有可见子项同高 36
      const filterRow = await page.evaluate(() => {
        const row = document.querySelector('.mv-filter-dialog .mv-filters');
        if (!row) return null;
        return [...row.children]
          .filter((el) => el.getBoundingClientRect().height > 0)
          .map((el) => Math.round(el.getBoundingClientRect().height));
      });
      expect(filterRow, '筛选行存在').not.toBeNull();
      expect(new Set(filterRow).size, `筛选行高度不一致：${JSON.stringify(filterRow)}`).toBe(1);
      expect(filterRow?.[0], '筛选行控件高度').toBeGreaterThanOrEqual(35);
      expect(filterRow?.[0], '筛选行控件高度').toBeLessThanOrEqual(36);
      await closeMediaFilters(page);

      // 2) 记录镜像筛选行同高，且按钮/下拉圆角只用令牌（10 或胶囊）
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table')).toBeVisible({ timeout: 15_000 });
      const recordsRow = await page.evaluate(() => {
        const row = document.querySelector('.records .filters');
        if (!row) return null;
        return [...row.children]
          .filter((el) => el.getBoundingClientRect().height > 20)
          .map((el) => {
            // 圆角只在真正的控件上校验（label 外壳本身无圆角，圆角在内层控件上）
            const control = el.matches('button, [role="combobox"], select')
              ? el
              : el.querySelector('button, [role="combobox"], select');
            // 输入框的圆角在外壳上（UiInput 根节点），不是 input 本身
            const shell =
              control ??
              (el.matches('input') ? el.parentElement : el.querySelector('input')?.parentElement);
            return {
              h: Math.round(el.getBoundingClientRect().height),
              radius: shell ? getComputedStyle(shell).borderTopLeftRadius : '',
            };
          });
      });
      expect(recordsRow, '记录筛选行存在').not.toBeNull();
      expect(new Set(recordsRow?.map((item) => item.h)).size, '记录筛选行同高').toBe(1);
      for (const item of recordsRow ?? []) {
        if (!item.radius) continue;
        const radius = Number.parseFloat(item.radius);
        expect(radius === 10 || radius > 100, `圆角必须是 token（10）或胶囊：${item.radius}`).toBe(
          true,
        );
      }

      // 3) 新建对话框：下拉触发器与输入框外壳同高，动效时长来自 --ui-dur-*
      await page.locator('button[data-view="movies"]').click();
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      // 说明文本必须接进 aria-describedby（读屏先播标题、再播用途）
      const describedById = await dialog.getAttribute('aria-describedby');
      expect(describedById, '对话框带 aria-describedby').toBeTruthy();
      await expect(page.locator(`#${describedById}`)).toContainText('平台 ID 必填');
      await page.waitForTimeout(400); // 等入场动画（scale 0.985）结束，否则 36px 会被读成 35px
      const boxes = await page.evaluate(() => {
        const read = (selector: string): number | null => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const box = el.parentElement ?? el;
          return Math.round(box.getBoundingClientRect().height);
        };
        const combo = document.querySelector('#mv-create-kind');
        return {
          select: combo ? Math.round(combo.getBoundingClientRect().height) : null,
          title: read('#mv-create-title'),
          platform: read('#mv-create-platform'),
          durations: [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] input')]
            .slice(0, 8)
            .map((el) => getComputedStyle(el).transitionDuration),
        };
      });
      expect(boxes.select, '对话框内下拉高度').toBe(36);
      expect(boxes.title, '对话框内输入框高度').toBe(36);
      expect(boxes.platform, '对话框内输入框高度').toBe(36);
      // 对话框标题不应带 UA 的 margin-block-start（否则标题比设计位置低 ~15px）
      const titleGap = await page.evaluate(() => {
        const h2 = document.querySelector('[role="dialog"] h2');
        const panel = h2?.parentElement;
        if (!h2 || !panel) return null;
        return {
          gap: Math.round(h2.getBoundingClientRect().top - panel.getBoundingClientRect().top),
          pad: Math.round(Number.parseFloat(getComputedStyle(panel).paddingTop)),
        };
      });
      expect(titleGap, '对话框标题存在').not.toBeNull();
      expect(
        Math.abs((titleGap?.gap ?? 0) - (titleGap?.pad ?? 0)),
        `标题顶部间距应等于面板 padding：gap=${titleGap?.gap} pad=${titleGap?.pad}`,
      ).toBeLessThanOrEqual(2);

      const overshoot = boxes.durations.filter(
        (value) => !['0.12s', '0.18s', '0.24s', '0s'].includes(value),
      );
      expect(overshoot, `动效时长必须来自 --ui-dur-*：${JSON.stringify(boxes.durations)}`).toEqual(
        [],
      );
    } finally {
      teardown(booted);
    }
  });
});

test.describe('UiSelect 组合框与浮层叠加', () => {
  test('combobox 语义 / 键盘选择 / Escape 分层关闭', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();

      // combobox 语义：触发器常驻焦点，弹层用 aria-activedescendant 标活动项
      // 模态打开时背景整块 inert（读屏/指针都进不去），关闭后必须撤掉
      await expect(page.locator('#app')).toHaveAttribute('inert', '');

      const combo = page.locator('#mv-create-kind');
      await expect(combo).toHaveAttribute('role', 'combobox');
      await expect(combo).toHaveAttribute('aria-haspopup', 'listbox');
      await expect(combo).toHaveAttribute('aria-expanded', 'false');

      await combo.click();
      await expect(combo).toHaveAttribute('aria-expanded', 'true');
      const listbox = page.locator('[role="listbox"]');
      await expect(listbox).toBeVisible();
      expect(await listbox.locator('[role="option"]').count(), '选项数量').toBeGreaterThanOrEqual(
        2,
      );

      // 活动项必须真实存在（aria-activedescendant 不能悬空）
      const firstActive = await combo.getAttribute('aria-activedescendant');
      expect(firstActive, '打开后应有活动项').toBeTruthy();
      expect(await page.locator(`#${firstActive}`).count(), '活动项 id 指向真实节点').toBe(1);

      // 键盘下移活动项 → Enter 选中并收起
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(120);
      const movedActive = await combo.getAttribute('aria-activedescendant');
      expect(movedActive, 'ArrowDown 移动活动项').not.toBe(firstActive);
      const movedText = (await page.locator(`#${movedActive}`).textContent())?.trim() ?? '';
      await page.keyboard.press('Enter');
      await expect(combo).toHaveAttribute('aria-expanded', 'false');
      expect((await combo.textContent())?.includes(movedText), '选中后触发器显示该选项').toBe(true);
      expect(
        await page.evaluate(() => document.activeElement?.getAttribute('role')),
        '焦点回到触发器',
      ).toBe('combobox');

      // 分层 Escape：下拉开着时第一次 Escape 只关下拉，对话框仍在
      await combo.click();
      await expect(combo).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(combo).toHaveAttribute('aria-expanded', 'false');
      await expect(dialog, 'Escape 分层：对话框不该被一起关掉').toBeVisible();
      expect(await page.evaluate(() => document.body.style.overflow), '滚动仍锁定').toBe('hidden');

      // 再按一次：本次已有输入（改了类型）⇒ 先弹未保存确认框（与详情抽屉同一套保护）
      await page.keyboard.press('Escape');
      const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' });
      await expect(confirm, '有输入时关闭先确认').toBeVisible();
      await expect(dialog, '确认框期间创建对话框仍在').toBeVisible();
      // 确认框自己按 Escape 只关自己
      await page.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      await expect(dialog).toBeVisible();
      // 真正放弃 → 两个浮层都关、inert 撤销、滚动锁还原
      await page.keyboard.press('Escape');
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '放弃修改' }).click();
      await expect(dialog).toBeHidden();
      await expect(confirm).toBeHidden();
      await expect(page.locator('#app'), '关闭后背景恢复可交互').not.toHaveAttribute('inert', '');
      expect(await page.evaluate(() => document.body.style.overflow), '滚动锁还原').toBe('');
    } finally {
      teardown(booted);
    }
  });
});

test.describe('原语不变式（记录镜像）', () => {
  test('Table 语义 / Pagination / 焦点环 / 390 溢出 / console', async ({ page }) => {
    const booted = await boot('records');
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table')).toBeVisible({ timeout: 15_000 });

      await expectNoUaFont(page);

      const table = page.locator('.records table');
      expect(await table.locator('th[scope="col"]').count(), '表头 scope').toBe(5);
      // 数值列（评分）右对齐：表头与单元格一致 + tabular-nums（数字位纵向对齐）
      const ratingAlign = await table.evaluate((el) => {
        const headers = [...el.querySelectorAll('thead th')];
        const ratingHeader = headers[headers.findIndex((th) => th.textContent.trim() === '评分')];
        const firstCell = el.querySelector('tbody tr')?.children[2];
        return {
          header: ratingHeader ? getComputedStyle(ratingHeader).textAlign : null,
          headerNumeric: ratingHeader ? getComputedStyle(ratingHeader).fontVariantNumeric : null,
          cell: firstCell ? getComputedStyle(firstCell).textAlign : null,
          cellNumeric: firstCell ? getComputedStyle(firstCell).fontVariantNumeric : null,
        };
      });
      expect(ratingAlign.header, '评分表头右对齐').toBe('right');
      expect(ratingAlign.headerNumeric, '评分表头等宽数字').toBe('tabular-nums');
      expect(ratingAlign.cell, '评分单元格右对齐').toBe('right');
      expect(ratingAlign.cellNumeric, '评分单元格等宽数字').toBe('tabular-nums');
      await expect(table.locator('caption')).toHaveText('记录表');
      await expect(table.locator('tbody tr')).toHaveCount(3);
      // 每行都有「打开」链接：无障碍名必须带记录键，读屏链接列表里可区分（WCAG 2.4.4）
      const openLinks = await page.locator('.records tbody a').evaluateAll((links) =>
        links.map((link) => ({
          text: link.textContent.trim(),
          label: link.getAttribute('aria-label') ?? '',
          key: link.closest('tr')?.querySelector('th')?.textContent?.trim() ?? '',
        })),
      );
      expect(openLinks.length, '每行一个链接').toBe(3);
      for (const link of openLinks) {
        expect(link.text).toBe('打开');
        expect(link.label, '链接名包含记录键').toContain(link.key);
      }
      expect(new Set(openLinks.map((link) => link.label)).size, '链接名互不相同').toBe(3);

      // 行表头：首列是 <th scope="row">（读屏在单元格间移动时播报行上下文），且不因 th 默认样式变粗
      expect(await table.locator('tbody th[scope="row"]').count(), '行表头数量 = 行数').toBe(3);
      const firstRowTags = await table
        .locator('tbody tr')
        .first()
        .locator('th, td')
        .evaluateAll((cells) => cells.map((cell) => cell.tagName.toLowerCase()));
      expect(firstRowTags[0], '首列必须是行表头').toBe('th');
      expect(firstRowTags.slice(1), '其余列仍是数据单元格').toEqual(['td', 'td', 'td', 'td']);
      const headerWeights = await page.evaluate(() => {
        const rowTh = document.querySelector('.records table tbody th[scope="row"]');
        const headTh = document.querySelector('.records table thead th');
        return {
          row: rowTh ? getComputedStyle(rowTh).fontWeight : '',
          head: headTh ? getComputedStyle(headTh).fontWeight : '',
        };
      });
      expect(headerWeights.row, '行表头保持正文粗细').toBe('400');
      expect(headerWeights.head, '列表头保持加粗').toBe('600');
      // 行可聚焦但保留表格语义（不能是 button）
      await expect(table.locator('tbody tr').first()).toHaveAttribute('tabindex', '0');
      await expect(table.locator('tbody tr').first()).not.toHaveAttribute('role', 'button');

      // 行 roving tabindex：整表只有一个 Tab 位，方向键在行间移动，Enter 打开详情（且详情是 UiDialog 承载的模态）
      const rowTabIndexes = await table
        .locator('tbody tr')
        .evaluateAll((rows) => rows.map((row) => row.getAttribute('tabindex')));
      expect(rowTabIndexes.filter((value) => value === '0').length, '整表只有一个行 Tab 位').toBe(
        1,
      );
      await table.locator('tbody tr').first().focus();
      await page.keyboard.press('ArrowDown');
      expect(
        await page.evaluate(() => {
          const rows = [...document.querySelectorAll('.records table tbody tr')];
          const active = document.activeElement;
          return active ? rows.indexOf(active as Element) : -1;
        }),
        'ArrowDown 在行间移动焦点',
      ).toBe(1);
      await page.keyboard.press('Enter');
      const recordDialog = page.getByRole('dialog');
      await expect(recordDialog, 'Enter 打开记录详情').toBeVisible();
      await expect(recordDialog).toHaveAttribute('aria-modal', 'true');
      await expect(page.locator('#app'), '详情打开时背景 inert').toHaveAttribute('inert', '');
      await page.keyboard.press('Escape');
      await expect(recordDialog, 'Escape 关闭详情').toBeHidden();
      await expect(page.locator('#app')).not.toHaveAttribute('inert', '');

      // 侧边导航（UiSideNav）：nav+ul+li 语义、aria-label、唯一 aria-current
      const sideNav = page.locator('nav.stores');
      await expect(sideNav).toHaveCount(1);
      expect(await sideNav.getAttribute('aria-label'), '侧栏 aria-label').toBe('镜像库列表');
      expect(await sideNav.locator('ul > li > button').count(), '列表项数量').toBeGreaterThan(0);
      expect(
        await sideNav.locator('button[aria-current="page"]').count(),
        'aria-current 唯一',
      ).toBe(1);
      // 切换库：aria-current 跟着走
      const storeButtons = sideNav.locator('ul > li > button');
      const firstStore = (await storeButtons.first().textContent()) ?? '';
      if ((await storeButtons.count()) > 1) {
        await storeButtons.nth(1).click();
        await expect(sideNav.locator('button[aria-current="page"]')).toHaveCount(1);
        expect(
          (await sideNav.locator('button[aria-current="page"]').textContent())?.trim(),
          '选中的是刚点的库',
        ).not.toBe(firstStore.trim());
      }
      // 切回第一个库，保证后续断言（行数/空态/换库）建立在确定的初始状态上
      if ((await storeButtons.count()) > 1) {
        await storeButtons.first().click();
        await expect(table.locator('tbody tr'), '切回第一个库的行数').toHaveCount(3);
      }

      const pager = page.locator('.records nav[aria-label="分页"]');
      await expect(pager).toHaveCount(1);
      // 提供 total 后：首页/上一页/下一页/尾页 + 「第 X / Y 页」；单页数据下四个按钮都禁用
      await expect(pager.locator('button')).toHaveCount(4);
      await expect(pager).toContainText('第 1 / 1 页');
      const pagerButtons = await pager.locator('button').evaluateAll((buttons) =>
        buttons.map((button) => ({
          text: button.textContent?.trim() ?? '',
          disabled: (button as HTMLButtonElement).disabled,
        })),
      );
      expect(pagerButtons.map((button) => button.text)).toEqual([
        '首页',
        '上一页',
        '下一页',
        '尾页',
      ]);
      expect(
        pagerButtons.every((button) => button.disabled),
        '单页时四个按钮全禁用',
      ).toBe(true);

      // 链接配色必须走品牌令牌（UA 默认蓝在暖色板上既刺眼又不协调）
      const readLinkColor = () =>
        page.evaluate(() => {
          const root = getComputedStyle(document.documentElement);
          const toRgb = (hex: string): string => {
            const raw = hex.trim().replace('#', '');
            const channel = (index: number) => Number.parseInt(raw.slice(index, index + 2), 16);
            return `rgb(${channel(0)}, ${channel(2)}, ${channel(4)})`;
          };
          const link = document.querySelector('.records table a');
          return {
            brand: toRgb(root.getPropertyValue('--ui-brand')),
            link: link ? getComputedStyle(link).color : '',
          };
        });
      await page.mouse.move(5, 5);
      const lightLink = await readLinkColor();
      expect(lightLink.link, '浅色链接色 = --ui-brand').toBe(lightLink.brand);

      // 空态出路：筛选无匹配时 UiTable 的 #empty 插槽给出「清除筛选条件」，点击后恢复
      await page.locator('.records .filters input').first().fill('zzzz-no-match');
      await expect(table.locator('tbody td[colspan]')).toContainText('暂无记录', {
        timeout: 10_000,
      });
      await expect(page.locator('.records [aria-live="polite"].sr-only')).toContainText(
        '当前筛选共 0 条记录',
      );
      const clearFilter = page.getByRole('button', { name: '清除筛选条件' });
      await expect(clearFilter, '表格空态给出清除筛选动作').toBeVisible();
      await clearFilter.click();
      await expect(table.locator('tbody tr'), '清除后恢复全部行').toHaveCount(3);
      await expect(page.locator('.records .filters input').first()).toHaveValue('');

      // 换库：旧库的行必须立刻消失并显示「加载中…」，不允许展示上一个库的数据
      const switchTargets = page.locator('nav.stores ul li button');
      expect(await switchTargets.count(), 'e2e 种子有两个库').toBe(2);
      await page.route('**/api/records**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        try {
          await route.continue();
        } catch {
          /* 请求可能已被取消 */
        }
      });
      await switchTargets.nth(1).click();
      // 加载态：8 条骨架行（与数据行同高 37px，表格不塌陷）+ sr-only 的「加载中…」状态播报
      const skeletonRows = table.locator('tbody tr[aria-hidden="true"]');
      await expect(skeletonRows, '换库显示骨架行').toHaveCount(8);
      const skeletonGeometry = await page.evaluate(() => {
        const skeleton = document.querySelector('.records tbody tr[aria-hidden="true"]');
        const status = document.querySelector('.records tbody [role="status"]');
        return {
          height: skeleton ? Math.round(skeleton.getBoundingClientRect().height) : null,
          status: status?.textContent?.trim() ?? null,
          statusSrOnly: status?.closest('td')?.classList.contains('sr-only') ?? null,
        };
      });
      expect(skeletonGeometry.height, '骨架行与数据行同高（37px）').toBe(37);
      // 数据加载后真实行也必须同高（否则骨架→数据会纵向跳位）
      await expect(table.locator('tbody tr[aria-hidden="true"]')).toHaveCount(0, {
        timeout: 15_000,
      });
      const realRowHeight = await table
        .locator('tbody tr')
        .first()
        .evaluate((row) => Math.round(row.getBoundingClientRect().height));
      expect(realRowHeight, '真实数据行高度与骨架行一致').toBe(37);
      expect(skeletonGeometry.status, 'sr-only 状态文案').toBe('加载中…');
      expect(skeletonGeometry.statusSrOnly, '状态文案视觉隐藏但可被读屏读出').toBe(true);
      await page.unroute('**/api/records**');
      await expect(table.locator('tbody tr'), '换成第二个库的行数').toHaveCount(2);
      await expect(table.locator('tbody th[scope="row"]').first()).toContainText('movie::881001');

      expectBrandRings(await tabTrail(page), 'light');
      await setTheme(page, 'dark');
      await page.mouse.move(5, 5);
      const darkLink = await readLinkColor();
      expect(darkLink.link, '深色链接色 = --ui-brand').toBe(darkLink.brand);
      expectBrandRings(await tabTrail(page), 'dark');
      await setTheme(page, 'light');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      await expectNoOverflow(page);
      expect(errors, `console: ${errors.join(' | ')}`).toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});

test.describe('小视口（390×360）', () => {
  test('对话框不越界，内容可内部滚动到操作按钮', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.setViewportSize({ width: 390, height: 360 });
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(400); // 等入场动画（scale 0.985）结束

      const geometry = await page.evaluate(() => {
        const panel = document.querySelector('[role="dialog"]');
        if (!panel) return null;
        const rect = panel.getBoundingClientRect();
        return {
          bottom: Math.round(rect.bottom),
          viewportHeight: window.innerHeight,
          scrollable: panel.scrollHeight > panel.clientHeight,
          overflowY: getComputedStyle(panel).overflowY,
        };
      });
      expect(geometry, '对话框存在').not.toBeNull();
      expect(geometry?.bottom ?? 1e9, '对话框不得越出视口').toBeLessThanOrEqual(
        geometry?.viewportHeight ?? 0,
      );
      expect(geometry?.overflowY, '超高内容靠内部滚动').toBe('auto');
      expect(geometry?.scrollable, '内容高于视口时可滚动').toBe(true);

      // 滚到底部：最后一个输入与「创建」按钮都必须可达
      await page.evaluate(() => {
        const panel = document.querySelector('[role="dialog"]');
        if (panel) panel.scrollTop = panel.scrollHeight;
      });
      // 下拉的锚点滚出视口时必须收起（否则只剩一列选项贴在屏幕边缘）
      await page.evaluate(() => {
        const panel = document.querySelector('[role="dialog"]');
        if (panel) panel.scrollTop = 0;
      });
      await dialog.locator('#mv-create-kind').click();
      await expect(page.locator('[role="listbox"]')).toBeVisible();
      await page.evaluate(() => {
        const panel = document.querySelector('[role="dialog"]');
        if (panel) panel.scrollTop = 200;
      });
      await expect(page.locator('[role="listbox"]'), '触发器滚出视口后收起').toHaveCount(0);

      const createButton = dialog.getByRole('button', { name: '创建', exact: true });
      await expect(createButton, '创建按钮可滚到视口内').toBeInViewport();
      await expect(createButton).toBeEnabled();
    } finally {
      teardown(booted);
    }
  });
});
