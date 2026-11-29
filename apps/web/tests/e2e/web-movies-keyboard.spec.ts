import { test, expect, type Page } from '@playwright/test';
import {
  boot,
  closeMediaFilters,
  confirmSave,
  openMediaFilters,
  teardown,
} from './ui-probe-helpers';

/**
 * 电影模块的键盘路径（从 web-movies.spec.ts 拆出：原文件超过 600 行尺寸门禁）。
 *
 * 覆盖两件「键盘用户才会坏」的事：
 * - 编辑态切换后焦点归属（保存/取消后不得落到 body）；
 * - 回车提交（创建条目 / 行内改名 / 新建标注）：UiInput 早期未转发 keydown，回车全是静默无操作。
 */

const wallCards = (page: Page) => page.locator('.mv-wall .mv-card');

test.describe('电影模块键盘路径', () => {
  test('编辑模式的焦点管理：进编辑聚焦字段、保存/取消后焦点回到「编辑」', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();

      // 进入编辑：焦点落到第一个字段（而不是随按钮卸载掉到 body）
      await drawer.getByRole('button', { name: '编辑' }).click();
      await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('mv-title');

      // 未改动直接取消：焦点回到「编辑」按钮
      await drawer.getByRole('button', { name: '取消' }).click();
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.textContent?.trim()))
        .toBe('编辑');

      // 改动后保存：同样回到「编辑」（不是 body）
      await drawer.getByRole('button', { name: '编辑' }).click();
      await page.locator('#mv-title').fill('焦点测试改名');
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.textContent?.trim()))
        .toBe('编辑');
      await expect(drawer.locator('h2')).toHaveText('焦点测试改名');

      // 确认没有任何一步把焦点丢到 body
      expect(
        await page.evaluate(() => document.activeElement === document.body),
        '焦点不应停留在 body',
      ).toBe(false);
    } finally {
      teardown(booted);
    }
  });

  test('回车提交路径：创建条目 / 行内改名 / 新建标注（键盘用户不依赖鼠标）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);

      // 1) 创建对话框：在标题输入框回车提交
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const createDialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(createDialog).toBeVisible();
      await page.locator('#mv-create-title').fill('回车创建的片子');
      await page.locator('#mv-create-provider').fill('777777');
      await page.locator('#mv-create-title').press('Enter');
      await expect(createDialog).toBeHidden({ timeout: 15_000 });
      await expect(wallCards(page)).toHaveCount(3, { timeout: 15_000 });
      await expect(page.locator('.mv-drawer h2')).toHaveText('回车创建的片子');
      await page.keyboard.press('Escape');
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 2) 抽屉内「新建标注」：回车创建并自动打标
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '＋ 新建标注' }).click();
      const markInput = drawer.locator('input[placeholder*="标注名"]').first();
      await markInput.fill('回车标注');
      await markInput.press('Enter');
      await expect(
        drawer.getByRole('button', { name: '回车标注', pressed: true }),
        '回车创建并打标',
      ).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();

      // 3) 标注管理：行内改名回车保存 → 退出编辑，且焦点回到该行「重命名」
      //    （保存后会把焦点还给按钮；若不做键盘合成点击守卫，回车会立刻再次进入编辑）
      await page.getByRole('button', { name: '管理标注' }).click();
      const marksDialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(marksDialog).toBeVisible();
      await marksDialog.getByRole('button', { name: '重命名' }).first().click();
      const renameInput = marksDialog.locator('input[type="text"]').first();
      await expect(renameInput).toBeFocused();
      await renameInput.fill('键盘改名');
      await renameInput.press('Enter');
      await expect(marksDialog.locator('input[type="text"]')).toHaveCount(0, { timeout: 15_000 });
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.textContent?.trim()))
        .toBe('重命名');
      await expect(marksDialog.getByText('键盘改名')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });
});

test('纯键盘完成一次行内改名：Enter 打开对话框 → Tab 到重命名 → 输入 → Enter → Tab 到关闭', async ({
  page,
}) => {
  const booted = await boot('movies');
  try {
    await page.goto(booted.base, { waitUntil: 'networkidle' });
    await expect(wallCards(page)).toHaveCount(2);

    // 全程只用键盘：先把焦点放到「管理标注」再 Enter 激活（不用鼠标点击）
    const manage = page.getByRole('button', { name: '管理标注' });
    await manage.evaluate((el) => (el as HTMLElement).focus());
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: '管理标注' });
    await expect(dialog).toBeVisible();

    // Tab 循环直到落在一个「重命名」按钮上（focus trap 必须让焦点留在面板内）
    const activeText = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    let sawRename = false;
    for (let step = 0; step < 30; step += 1) {
      if ((await activeText()) === '重命名') {
        sawRename = true;
        break;
      }
      await page.keyboard.press('Tab');
    }
    expect(sawRename, 'Tab 能到达「重命名」按钮').toBe(true);

    await page.keyboard.press('Enter');
    await expect(
      dialog.locator('input[type="text"]').first(),
      'Enter 激活后进入编辑态且输入框获得焦点',
    ).toBeFocused();

    await page.keyboard.type('键盘流程改名');
    await page.keyboard.press('Enter');
    await expect(dialog.locator('input[type="text"]')).toHaveCount(0, { timeout: 15_000 });
    await expect(dialog.getByText('键盘流程改名')).toBeVisible();
    await expect.poll(activeText, '改名后焦点回到该行「重命名」').toBe('重命名');

    // Tab 到「关闭」并 Enter：对话框关闭，焦点归还触发按钮
    for (let step = 0; step < 30; step += 1) {
      if ((await activeText()) === '关闭') break;
      await page.keyboard.press('Tab');
    }
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(manage, '关闭后焦点回到「管理标注」').toBeFocused();
  } finally {
    teardown(booted);
  }
});

test('快捷键 n 打开「添加条目」；输入态与浮层内不触发', async ({ page }) => {
  const booted = await boot('movies');
  try {
    await page.goto(booted.base, { waitUntil: 'networkidle' });
    await expect(wallCards(page)).toHaveCount(2);

    // 空白处按 n：创建框打开且焦点在首字段
    await page.keyboard.press('n');
    const createDialog = page.getByRole('dialog', { name: '添加条目' });
    await expect(createDialog, 'n 打开创建框').toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#mv-create-kind'), '首字段聚焦').toBeFocused();
    await expect(
      page.getByRole('button', { name: '＋ 添加条目' }),
      '创建键声明快捷键',
    ).toHaveAttribute('aria-keyshortcuts', 'n');
    await page.keyboard.press('Escape');
    await expect(createDialog).toBeHidden();

    // 输入框内键入 n 是正常打字，不弹框（搜索/筛选在 Modal 内）
    await openMediaFilters(page);
    const search = page.locator('.mv-filter-dialog input[type="search"]');
    await search.click();
    await page.keyboard.type('n');
    await expect(search).toHaveValue('n');
    await expect(createDialog).toBeHidden();
    await search.fill('');
    await closeMediaFilters(page);

    // 抽屉打开时 n 让位
    await wallCards(page).first().click();
    const drawer = page.locator('.mv-drawer');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('n');
    await expect(createDialog, '浮层内 n 不叠加创建框').toBeHidden();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  } finally {
    teardown(booted);
  }
});

test('快捷键 ? 打开帮助：列出 / 与 n；输入态键入 ? 不弹框', async ({ page }) => {
  const booted = await boot('movies');
  try {
    await page.goto(booted.base, { waitUntil: 'networkidle' });
    await expect(wallCards(page)).toHaveCount(2);

    const helpButton = page.getByRole('button', { name: '快捷键帮助（?）' });
    await expect(helpButton, '帮助入口声明快捷键').toHaveAttribute('aria-keyshortcuts', '?');

    await page.keyboard.press('Shift+/');
    const help = page.getByRole('dialog', { name: '键盘快捷键' });
    await expect(help, '? 打开帮助').toBeVisible({ timeout: 10_000 });
    await expect(help).toContainText('聚焦搜索框');
    await expect(help).toContainText('添加条目');

    // 键帽原语在真实消费面的契约：20px 高、等宽、≥1px 边框（与画廊探针同口径）
    const kbdStyles = await page.evaluate(() => {
      const kbds = [...document.querySelectorAll('[role="dialog"] kbd')];
      return kbds.map((el) => {
        const s = getComputedStyle(el);
        return {
          height: Math.round(el.getBoundingClientRect().height),
          font: s.fontFamily,
          borderWidth: Number.parseFloat(s.borderTopWidth),
        };
      });
    });
    expect(kbdStyles.length, '帮助内键帽数量').toBeGreaterThanOrEqual(3);
    expect(
      kbdStyles.every((row) => row.height === 20),
      `帮助内键帽均为 20px 高：${JSON.stringify(kbdStyles.map((row) => row.height))}`,
    ).toBe(true);
    expect(
      kbdStyles.every((row) => /mono|Menlo|Consolas/i.test(row.font)),
      '帮助内键帽为等宽字体',
    ).toBe(true);
    expect(
      kbdStyles.every((row) => row.borderWidth >= 1),
      '帮助内键帽边框可辨',
    ).toBe(true);

    // 焦点在对话框内；Tab 不逃逸（焦点陷阱）
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false,
          ),
        { message: '打开后焦点进入帮助对话框', timeout: 5_000 },
      )
      .toBe(true);
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(
        () => document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false,
      );
      expect(inside, `第 ${index + 1} 次 Tab 仍在帮助对话框内`).toBe(true);
    }

    // Esc 关闭后焦点归还「?」入口（快捷键打开的对话框无触发元素）
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await expect(helpButton, 'Esc 后焦点回到 ? 入口').toBeFocused();

    // 窄屏：帮助对话框不越出 320px 视口，按钮仍在视口内
    await page.setViewportSize({ width: 320, height: 700 });
    await page.keyboard.press('Shift+/');
    await expect(help).toBeVisible();
    const narrow = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const button = document.querySelector('[data-shortcuts-help]');
      if (!dialog || !button) return null;
      return {
        dialogRight: Math.round(dialog.getBoundingClientRect().right),
        buttonRight: Math.round(button.getBoundingClientRect().right),
        viewport: window.innerWidth,
      };
    });
    expect(narrow, '窄屏元素存在').not.toBeNull();
    expect(narrow!.dialogRight, '帮助对话框不越出窄屏').toBeLessThanOrEqual(narrow!.viewport + 1);
    expect(narrow!.buttonRight, '? 入口不越出窄屏').toBeLessThanOrEqual(narrow!.viewport + 1);

    // 窄屏下对话框内所有可聚焦元素都应在视口内（Tab 顺序不会把焦点带到屏外）
    const focusableRects = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return null;
      return Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).map((el) => Math.round(el.getBoundingClientRect().right));
    });
    expect(focusableRects, '帮助内可聚焦元素存在').not.toBeNull();
    expect(focusableRects!.length, '至少一个可聚焦元素').toBeGreaterThan(0);
    expect(
      focusableRects!.every((right) => right <= 321),
      `窄屏下可聚焦元素均在视口内：${JSON.stringify(focusableRects)}`,
    ).toBe(true);

    // 窄屏 Tab×3 仍停留在对话框内（顺序可用）
    for (let index = 0; index < 3; index += 1) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(
        () => document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false,
      );
      expect(inside, `窄屏第 ${index + 1} 次 Tab 仍在帮助对话框内`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 800 });

    // 强制色：? 入口保留可辨边框
    await page.emulateMedia({ forcedColors: 'active' });
    const borderWidth = await page.evaluate(() => {
      const button = document.querySelector('[data-shortcuts-help]');
      return button ? Number.parseFloat(getComputedStyle(button).borderTopWidth) : null;
    });
    expect(borderWidth, '强制色下 ? 入口有可辨边框').not.toBeNull();
    expect(borderWidth as number).toBeGreaterThanOrEqual(1);
    await page.emulateMedia({ forcedColors: 'none' });

    // 暗色主题：帮助内键帽的文字对表面底对比度 ≥4.5（消费面也走双主题令牌）
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      document.documentElement.classList.add('dark');
    });
    await page.keyboard.press('Shift+/');
    await expect(help, '暗色下帮助可见').toBeVisible();
    const darkContrast = await page.evaluate(() => {
      const kbd = document.querySelector('[role="dialog"] kbd');
      if (!kbd) return null;
      const style = getComputedStyle(kbd);
      const parse = (value: string): number[] | null => {
        const match = value.match(/rgba?\(([^)]+)\)/);
        if (!match) return null;
        return (match[1] ?? '').split(',').map((part) => Number.parseFloat(part.trim()));
      };
      const channel = (value: number): number => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (rgb: number[]): number =>
        0.2126 * channel(rgb[0] ?? 0) +
        0.7152 * channel(rgb[1] ?? 0) +
        0.0722 * channel(rgb[2] ?? 0);
      const fg = parse(style.color);
      const bg = parse(style.backgroundColor);
      if (!fg || !bg) return null;
      const light = Math.max(luminance(fg), luminance(bg));
      const dark = Math.min(luminance(fg), luminance(bg));
      return Number(((light + 0.05) / (dark + 0.05)).toFixed(2));
    });
    expect(darkContrast, '暗色键帽对比度可计算').not.toBeNull();
    expect(darkContrast as number, '暗色键帽对比度 ≥4.5').toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await page.evaluate(() => {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.classList.remove('dark');
    });

    // 输入框内键入 ? 是字符，不弹帮助（搜索/筛选在 Modal 内）
    await openMediaFilters(page);
    const search = page.locator('.mv-filter-dialog input[type="search"]');
    await search.click();
    await page.keyboard.press('Shift+/');
    // 布局差异：Shift+/ 可能键入 '?' 或 '/'，两者都算「作为文字输入」；关键是不弹帮助
    expect(['?', '/']).toContain(await search.inputValue());
    await expect(help).toBeHidden();
  } finally {
    teardown(booted);
  }
});
