/**
 * 电影模块端到端（ADR-032；私人影院面）。默认视图即「我的媒体库」。
 *
 * 种子经 server API 直写（跨进程落库，不采信 UI 文案）；断言面覆盖：
 * 海报墙渲染 / 标注与状态过滤 / 详情编辑（CAS）/ 打标与内联建标 /
 * 409 冲突呈现 / 双主题令牌差异 / 添加条目。
 */
import os from 'node:os';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { cleanupDb, freePort, killTree, startServer, waitHttp } from './harness';
import {
  closeMediaFilters,
  confirmDeleteMark,
  confirmSave,
  openMediaFilters,
  setTheme,
} from './ui-probe-helpers';

interface Seeded {
  interstellarId: string;
  oppenheimerId: string;
  nolanMarkId: string;
  classicMarkId: string;
}

interface Booted {
  server: ChildProcess;
  dbPath: string;
  base: string;
  serverPort: number;
  seeded: Seeded;
}

async function seedMovies(serverPort: number): Promise<Seeded> {
  const base = `http://127.0.0.1:${serverPort}`;
  const post = async (url: string, body: unknown) => {
    const response = await fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status, `${url} -> ${response.status}`).toBeLessThan(300);
    return (await response.json()) as { [key: string]: { id: string } };
  };

  const nolan = await post('/api/marks', { name: '诺兰导演', color: '#6d28d9' });
  const classic = await post('/api/marks', { name: '高分经典', color: '#047857' });
  const interstellar = await post('/api/media', {
    kind: 'movie',
    title: '星际穿越',
    year: 2014,
    runtime: 169,
    status: 2,
    rating: 10,
    summary: '穿越虫洞寻找人类新家园。',
    links: [{ platform: 'tmdb', providerId: '157336', storeKey: 'movie::157336' }],
  });
  const oppenheimer = await post('/api/media', {
    kind: 'movie',
    title: '奥本海默',
    year: 2023,
    status: 1,
    rating: 0,
    links: [{ platform: 'tmdb', providerId: '872585', storeKey: 'movie::872585' }],
  });

  const tag = await fetch(`${base}/api/media/${interstellar.media!.id}/marks`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markIds: [nolan.mark!.id, classic.mark!.id] }),
  });
  expect(tag.status).toBe(200);

  return {
    interstellarId: interstellar.media!.id,
    oppenheimerId: oppenheimer.media!.id,
    nolanMarkId: nolan.mark!.id,
    classicMarkId: classic.mark!.id,
  };
}

async function boot(): Promise<Booted> {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-movies-${Date.now()}-${serverPort}.sqlite`);
  const server = startServer(serverPort, dbPath);
  await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
  const seeded = await seedMovies(serverPort);
  return { server, dbPath, base: `http://127.0.0.1:${serverPort}/`, serverPort, seeded };
}

function teardown(booted: Booted): void {
  killTree(booted.server);
  cleanupDb(booted.dbPath);
}

const wallCards = (page: Page) => page.locator('.mv-wall .mv-card');
/** 按标题定位卡片（无海报时占位文本与标题同文——必须按卡片容器收窄，avoid strict 违规）。 */
const cardWith = (page: Page, title: string) => page.locator('.mv-card', { hasText: title });

test.describe('电影模块（默认视图）', () => {
  test('海报墙渲染 + 标注过滤 + 状态过滤', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      await expect(wallCards(page)).toHaveCount(2);
      await expect(cardWith(page, '星际穿越')).toBeVisible();
      await expect(cardWith(page, '奥本海默')).toBeVisible();

      // 墙卡片评分与详情徽章同构：★ + 数字（避免裸数字歧义）
      const interstellar = cardWith(page, '星际穿越');
      await expect(interstellar.locator('.sub .rating')).toHaveText('★ 10');
      const oppenheimer = cardWith(page, '奥本海默');
      // 未评分（rating 0）不显示评分段
      await expect(oppenheimer.locator('.sub .rating')).toHaveCount(0);

      // 标注过滤（客户端）：诺兰导演 → 1 部；取消 → 2 部。
      await openMediaFilters(page);
      const filters = page.locator('.mv-filter-dialog');
      await filters.getByRole('button', { name: /诺兰导演/ }).click();
      await expect(wallCards(page)).toHaveCount(1);
      await expect(cardWith(page, '星际穿越')).toBeVisible();
      await filters.getByRole('button', { name: /诺兰导演/ }).click();
      await expect(wallCards(page)).toHaveCount(2);

      // 状态过滤（服务端）：想看 → 奥本海默。
      const statusSeg = page.getByRole('group', { name: '状态' });
      await statusSeg.getByRole('button', { name: '想看' }).click();
      await expect(wallCards(page)).toHaveCount(1);
      await expect(cardWith(page, '奥本海默')).toBeVisible();
      await statusSeg.getByRole('button', { name: '全部' }).click();
      await expect(wallCards(page)).toHaveCount(2);
      await closeMediaFilters(page);
    } finally {
      teardown(booted);
    }
  });

  test('详情抽屉：编辑状态/评分（CAS 保存）+ 打标 + 内联建标', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);

      // 打开奥本海默详情 → 编辑 → 改状态为「在看」+ 评分 6 → 保存。
      await cardWith(page, '奥本海默').click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();

      // 来源（provenance）chips 是纯展示：文本只能「字段 · 来源/手工」，不得泄漏内部实现细节
      // （真实回归：给 Chip 加 data-ui-chip 钩子时误插成文本节点，页面出现「data-ui-chip-title · tmdb」）。
      expect(await page.locator('body').innerText()).not.toContain('data-ui-chip');
      const provenanceTexts = await drawer.locator('.mv-provenance > *').allInnerTexts();
      expect(provenanceTexts.length, '来源 chips 有内容').toBeGreaterThan(0);
      for (const text of provenanceTexts) {
        expect(text.trim(), '来源文案').toMatch(/^[A-Za-z]+ · \S+$/);
      }
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.getByRole('button', { name: '在看' }).click();
      await drawer.locator('[role="slider"] [data-star]').nth(2).click(); // 6 分
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(drawer.getByText('★ 6')).toBeVisible({ timeout: 15_000 });

      // 打标：勾选「诺兰导演」。
      await drawer.getByRole('button', { name: /诺兰导演/ }).click();
      await expect(drawer.getByRole('button', { name: /诺兰导演/ })).toHaveAttribute(
        'aria-pressed',
        'true',
        { timeout: 15_000 },
      );

      // 内联建标并打标。
      await drawer.getByRole('button', { name: '＋ 新建标注' }).click();
      await drawer.getByPlaceholder(/标注名/).fill('雨中观影');
      await drawer.getByRole('button', { name: '创建并打标' }).click();
      await expect(drawer.getByRole('button', { name: /雨中观影/ })).toHaveAttribute(
        'aria-pressed',
        'true',
        { timeout: 15_000 },
      );

      // 关闭抽屉：卡片角标显示「在看」。
      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(drawer).toBeHidden();
      const card = page.locator('.mv-card', { hasText: '奥本海默' });
      await expect(card.locator('.mv-badge[data-status="3"]')).toBeVisible();

      // 服务端复核（跨进程落库）：状态与 marks 已持久化。
      const list = (await (
        await fetch(
          `http://127.0.0.1:${booted.serverPort}/api/media?q=${encodeURIComponent('奥本海默')}`,
        )
      ).json()) as { entries: Array<{ media: { status: number }; marks: unknown[] }> };
      expect(list.entries[0]?.media.status).toBe(3);
      expect(list.entries[0]?.marks.length).toBe(2);
    } finally {
      teardown(booted);
    }
  });

  test('双主题：dark 切换改变电影画布令牌（--mv-bg）', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall')).toBeVisible({ timeout: 15_000 });
      const readToken = () =>
        page.evaluate(() =>
          getComputedStyle(document.documentElement).getPropertyValue('--mv-bg').trim(),
        );
      const lightBg = await readToken();
      expect(lightBg).not.toBe('');
      await setTheme(page, 'dark');
      await expect.poll(readToken).not.toBe(lightBg);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    } finally {
      teardown(booted);
    }
  });

  test('添加条目：创建后入墙并可打开详情', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);

      const heroValues = () => page.locator('.mv-hero-stats b').allTextContents();
      const heroBefore = await heroValues();

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      // 打开即聚焦第一个字段（Kind 选择器）：键盘用户无需先 Tab 找位
      await expect(page.locator('#mv-create-kind')).toBeFocused();
      await page.locator('#mv-create-title').fill('教父');
      await page.locator('#mv-create-provider').fill('238');
      await page.locator('#mv-create-storekey').fill('movie::238');
      await page.getByRole('button', { name: '创建', exact: true }).click();

      await expect(wallCards(page)).toHaveCount(3, { timeout: 15_000 });
      // 创建后直接打开详情（抽屉内标题可见）。
      await expect(page.locator('.mv-drawer h2')).toHaveText('教父');
      // hero 摘要随数据变更：新增 → 条目数 +1
      await expect
        .poll(async () => (await heroValues())[0], { timeout: 15_000 })
        .toBe(String(Number(heroBefore[0]) + 1));
      expect((await heroValues())[1], '未看新片不改变已看过').toBe(heroBefore[1]);

      // 编辑状态 → 已看过 +1（watched 也要随编辑刷新）
      const drawer = page.locator('.mv-drawer');
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.getByRole('group').first().getByRole('button', { name: '看过' }).click();
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect
        .poll(async () => (await heroValues())[1], { timeout: 15_000 })
        .toBe(String(Number(heroBefore[1]) + 1));
    } finally {
      teardown(booted);
    }
  });

  test('管理标注对话框：列表/使用次数/重命名/删除（级联回筛选条）', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);

      await page.getByRole('button', { name: '管理标注' }).click();
      const dialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(dialog).toBeVisible();
      const rows = dialog.locator('.mv-row');
      await expect(rows, '种子 2 个标注').toHaveCount(2);

      const nolanRow = rows.filter({ hasText: '诺兰导演' });
      await expect(nolanRow).toHaveCount(1);
      // 使用次数（星际穿越同时打了两个标）
      await expect(nolanRow).toContainText('1 部');
      await expect(nolanRow.locator('input[type="color"]'), '非编辑态无颜色输入').toHaveCount(0);

      // 重命名：编辑态出现 颜色输入 + 保存/取消
      // 进入编辑态后行内名称变成输入框，hasText 过滤会失配 → 先记下行索引
      const nolanIndex = await rows.evaluateAll((elements) =>
        elements.findIndex((element) => element.textContent?.includes('诺兰导演')),
      );
      await nolanRow.getByRole('button', { name: '重命名' }).click();
      const editRow = rows.nth(nolanIndex);
      const colorInput = editRow.locator('input[type="color"]');
      await expect(colorInput, '编辑态显示颜色输入').toBeVisible();
      await expect(colorInput).toHaveAttribute('aria-label', '标注颜色');
      // 原生取色器也要与设计系统同高同圆角（此前 34×32 / 8px，与 36px 按钮不齐）
      const rowGeometry = await editRow.evaluate((row) => {
        const color = row.querySelector('input[type="color"]');
        const button = [...row.querySelectorAll('button')].find((item) =>
          item.textContent?.includes('保存'),
        );
        if (!color || !button) return null;
        const colorRect = color.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        return {
          colorWidth: Math.round(colorRect.width),
          colorHeight: Math.round(colorRect.height),
          buttonHeight: Math.round(buttonRect.height),
          radius: getComputedStyle(color).borderRadius,
        };
      });
      expect(rowGeometry, '取色器几何可读').not.toBeNull();
      expect(rowGeometry?.colorHeight, '颜色块高度 = 按钮高度').toBe(rowGeometry?.buttonHeight);
      expect(rowGeometry?.colorWidth, '颜色块为方形').toBe(rowGeometry?.colorHeight);
      expect(rowGeometry?.radius, '圆角走控制档 10px').toBe('10px');
      await editRow.locator('input[type="text"]').fill('诺兰系');
      await editRow.getByRole('button', { name: '保存' }).click();
      await expect(
        dialog.locator('.mv-row').filter({ hasText: '诺兰系' }),
        '列表内名称已更新',
      ).toHaveCount(1, { timeout: 15_000 });

      // 关闭对话框：工具栏筛选条同步为新名字
      await dialog.getByRole('button', { name: '关闭' }).click();
      await expect(dialog).toBeHidden();
      await openMediaFilters(page);
      const filters = page.locator('.mv-filter-dialog');
      await expect(filters.getByRole('button', { name: /诺兰系/ })).toBeVisible({
        timeout: 15_000,
      });
      await closeMediaFilters(page);

      // 删除「高分经典」：列表剩 1 行 + 筛选条移除 + 条目不被级联删除
      await page.getByRole('button', { name: '管理标注' }).click();
      await expect(dialog).toBeVisible();
      await dialog
        .locator('.mv-row')
        .filter({ hasText: '高分经典' })
        .getByRole('button', { name: '删除' })
        .click();
      // 删除有二次确认
      await confirmDeleteMark(page);
      await expect(dialog.locator('.mv-row'), '删除后剩 1 行').toHaveCount(1, { timeout: 15_000 });
      await expect(dialog.locator('.mv-row')).toContainText('诺兰系');
      await dialog.getByRole('button', { name: '关闭' }).click();
      await expect(dialog).toBeHidden();
      await openMediaFilters(page);
      const filtersAfterDelete = page.locator('.mv-filter-dialog');
      await expect(filtersAfterDelete.getByRole('button', { name: /高分经典/ })).toHaveCount(0);
      await closeMediaFilters(page);
      await expect(wallCards(page), '条目不受标注删除影响').toHaveCount(2);
    } finally {
      teardown(booted);
    }
  });

  test('未保存修改守卫：Escape/关闭按钮/取消 都先确认，继续编辑保留输入', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      await cardWith(page, '星际穿越').click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.locator('#mv-title').fill('临时标题');

      const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' });

      // Escape：先弹确认框，抽屉不关
      await page.keyboard.press('Escape');
      await expect(confirm, 'Escape 弹确认框').toBeVisible();
      await expect(drawer, '抽屉仍在').toBeVisible();
      await confirm.getByRole('button', { name: '继续编辑' }).click();
      await expect(confirm).toBeHidden();
      await expect(drawer.locator('#mv-title'), '继续编辑后输入保留').toHaveValue('临时标题');

      // 顶部关闭按钮：同样被拦截
      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(confirm, '关闭按钮弹确认框').toBeVisible();
      await expect(drawer).toBeVisible();
      // 确认框上的 Escape 只关确认框，不关抽屉
      await page.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      await expect(drawer, 'Escape 只关最上层').toBeVisible();
      await expect(drawer.locator('#mv-title'), '抽屉仍处于编辑态').toHaveValue('临时标题');

      // 取消按钮：同样先确认；放弃修改 → 退回查看态（抽屉不关）、数据未变
      await drawer.getByRole('button', { name: '取消' }).click();
      await expect(confirm, '取消按钮弹确认框').toBeVisible();
      await confirm.getByRole('button', { name: '放弃修改' }).click();
      await expect(confirm).toBeHidden();
      await expect(drawer, '取消只退出编辑态，不关抽屉').toBeVisible();
      await expect(drawer.getByRole('button', { name: '编辑' }), '已回到查看态').toBeVisible();
      await expect(drawer.locator('#mv-title'), '编辑输入框已移除').toHaveCount(0);

      // 查看态无未保存修改：关闭不弹确认框
      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(drawer).toBeHidden();
      await expect(confirm).toBeHidden();
      await expect(cardWith(page, '星际穿越'), '列表标题未被改动').toBeVisible();
    } finally {
      teardown(booted);
    }
  });

  test('未保存修改时浏览器离开被拦截（beforeunload 生命周期正确）', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);

      const unloadBlocked = () =>
        page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        });

      // 查看态/未编辑：不拦截
      await expect(wallCards(page).first()).toBeVisible();
      expect(await unloadBlocked(), '未编辑时不拦截离开').toBe(false);

      // 进入编辑并改一个字段 → 拦截刷新/关标签页
      await cardWith(page, '星际穿越').click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.locator('#mv-title').fill('星际穿越（未保存）');
      await page.waitForTimeout(200);
      expect(await unloadBlocked(), '脏编辑状态拦截离开').toBe(true);

      // 放弃修改回到查看态 → 解除拦截
      await drawer.getByRole('button', { name: '取消' }).click();
      const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
      await expect(discard).toBeVisible();
      await discard.getByRole('button', { name: '放弃修改' }).click();
      await expect(discard).toBeHidden();
      await page.waitForTimeout(200);
      expect(await unloadBlocked(), '放弃后解除拦截').toBe(false);

      // 关闭抽屉（组件卸载）→ 仍不拦截
      await drawer.getByRole('button', { name: '关闭' }).click();
      await expect(drawer).toBeHidden();
      expect(await unloadBlocked(), '组件卸载后不残留监听').toBe(false);
    } finally {
      teardown(booted);
    }
  });

  test('添加条目：已输入内容后关闭需确认（继续编辑 / 放弃修改）', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);

      const createDialog = page.getByRole('dialog', { name: '添加条目' });
      const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' });

      // 空表单：Escape 直接关闭，不打扰
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      await expect(createDialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(createDialog).toBeHidden();
      await expect(confirm).toBeHidden();

      // 已输入：Escape 先确认；继续编辑保留输入
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      await expect(createDialog).toBeVisible();
      await page.locator('#mv-create-title').fill('教父');
      await page.keyboard.press('Escape');
      await expect(confirm, '已输入后关闭先确认').toBeVisible();
      await expect(createDialog).toBeVisible();
      await confirm.getByRole('button', { name: '继续编辑' }).click();
      await expect(confirm).toBeHidden();
      await expect(page.locator('#mv-create-title'), '继续编辑保留输入').toHaveValue('教父');

      // 已输入内容时浏览器离开同样被拦（与详情编辑同一套 beforeunload 守卫）
      const unloadBlocked = () =>
        page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        });
      expect(await unloadBlocked(), '新建表单也要拦浏览器离开').toBe(true);

      // 取消按钮同样先确认；放弃修改 → 关闭并清空（再次打开是空表单）
      await createDialog.getByRole('button', { name: '取消' }).click();
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '放弃修改' }).click();
      await expect(createDialog).toBeHidden();
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      await expect(createDialog).toBeVisible();
      await expect(page.locator('#mv-create-title'), '放弃后表单已重置').toHaveValue('');
      await page.waitForTimeout(200);
      expect(await unloadBlocked(), '放弃后解除离开拦截').toBe(false);
      await page.keyboard.press('Escape');
      await expect(createDialog).toBeHidden();
    } finally {
      teardown(booted);
    }
  });

  test('筛选不影响 hero 全库统计；空态只显示一个图标', async ({ page }) => {
    const booted = await boot();
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(wallCards(page)).toHaveCount(2);
      const statsBefore = await page.locator('.mv-hero-stats b').allTextContents();

      await openMediaFilters(page);
      const filterSearch = page.locator('.mv-filter-dialog input[type="search"]');
      await filterSearch.fill('zzzz-no-match');
      await expect(wallCards(page)).toHaveCount(0);
      await expect(page.getByText('没有匹配的条目')).toBeVisible({ timeout: 15_000 });

      // hero 摘要描述的是「库」，不是当前筛选结果 —— 不应变成 0 个条目
      const statsAfter = await page.locator('.mv-hero-stats b').allTextContents();
      expect(statsAfter, '筛选不改变全库统计').toEqual(statsBefore);
      expect(statsAfter[0], '全库条目数仍为 2').toBe('2');

      // 空态视觉锚点只能有一个图标（回归：UiIcon 迁移时条件被丢、放大镜与胶片同时出现）
      // 标题 div 的父节点就是 EmptyState 根（图标槽是其直接子节点）
      const emptyRoot = page.getByText('没有匹配的条目').locator('..');
      expect(await emptyRoot.locator('svg').count(), '空态只显示一个图标').toBe(1);

      await filterSearch.fill('');
      await expect(wallCards(page)).toHaveCount(2);
      await closeMediaFilters(page);
      expect(await page.locator('.mv-hero-stats b').allTextContents(), '清筛选后统计不变').toEqual(
        statsBefore,
      );
    } finally {
      teardown(booted);
    }
  });
});

test('搜索快捷键：/ 聚焦搜索框，输入中让位给打字', async ({ page }) => {
  const booted = await boot();
  try {
    await page.goto(booted.base, { waitUntil: 'networkidle' });
    await expect(wallCards(page)).toHaveCount(2);

    // 空白处按 / → 打开搜索/筛选 Modal，焦点落在搜索框
    await page.locator('h2').first().click();
    await page.keyboard.press('/');
    const filterDialog = page.locator('.mv-filter-dialog');
    await expect(filterDialog).toBeVisible();
    const search = filterDialog.locator('input[type="search"]');
    await expect(search).toHaveAttribute('aria-keyshortcuts', '/');
    await expect(search, '/ 聚焦搜索框').toBeFocused();
    await page.keyboard.type('星际');
    await expect(search).toHaveValue('星际');

    // 输入框里按 / 是正常字符：不该被快捷键吞掉
    await page.keyboard.press('/');
    await expect(search).toHaveValue('星际/');

    // 关闭筛选 Modal；创建对话框里 / 同样让位
    await closeMediaFilters(page);
    await page.getByRole('button', { name: '＋ 添加条目' }).click();
    const dialog = page.getByRole('dialog', { name: '添加条目' });
    await expect(dialog).toBeVisible();
    await page.locator('#mv-create-title').focus();
    await page.keyboard.press('/');
    await expect(page.locator('#mv-create-title')).toHaveValue('/');
    // 有输入 ⇒ 关闭前先确认（未保存守卫），确认后关对话框
    await page.keyboard.press('Escape');
    const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: '放弃修改' }).click();
    await expect(dialog).toBeHidden();

    // 记录镜像：/ 聚焦记录搜索框
    await page.locator('button[data-view="records"]').click();
    await expect(page.locator('.records table')).toBeVisible({ timeout: 15_000 });
    await page.locator('.records h2').first().click();
    await page.keyboard.press('/');
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('aria-keyshortcuts') === '/'),
      '/ 聚焦记录搜索框',
    ).toBe(true);
  } finally {
    teardown(booted);
  }
});
