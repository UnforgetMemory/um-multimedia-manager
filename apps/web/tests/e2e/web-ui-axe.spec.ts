import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  boot,
  confirmDeleteMark,
  setLocale,
  teardown,
  closeMediaFilters,
  openMediaFilters,
} from './ui-probe-helpers';

/**
 * 自动化无障碍扫描（axe-core）：补「人工清单 + 定点断言」覆盖不到的规则面。
 *
 * 只拦 **serious / critical** 级违规（axe 的 impact 分级）：minor/moderate 多是风格建议，
 * 全量拦截会让守卫变成噪声。规则面覆盖：ARIA 误用、名称/角色、landmark、heading 顺序、
 * 颜色对比、可聚焦滚动容器、重复 id 等。
 *
 * 每个界面都扫：电影墙、记录表、详情抽屉、添加对话框、深色主题。
 */
const require_ = createRequire(import.meta.url);
const AXE_PATH = require_.resolve('axe-core/axe.min.js', {
  paths: [path.join(process.cwd(), '..')],
});

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string[]; failureSummary?: string }>;
}

async function runAxe(
  page: Page,
  context: string,
  disabledRules: string[] = [],
): Promise<AxeViolation[]> {
  // 等入场动画收敛再扫：过渡中的半透明文字会让 axe 读到中间态颜色（实测 Select 面板
  // form 的 opacity 过渡触发 color-contrast 假违规），必须先等 getAnimations 结束。
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const deadline = performance.now() + 1500;
        const tick = () => {
          const running = document.getAnimations().filter((a) => a.playState === 'running');
          if (running.length === 0 || performance.now() > deadline) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
      }),
  );
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async (rules) => {
    const axe = (globalThis as unknown as { axe: { run: (ctx?: unknown) => Promise<unknown> } })
      .axe;
    return (await axe.run(document, {
      resultTypes: ['violations'],
      rules: Object.fromEntries(rules.map((id) => [id, { enabled: false }])),
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      },
    })) as {
      violations: Array<{
        id: string;
        impact: string | null;
        help: string;
        nodes: Array<{ target: string[]; failureSummary?: string }>;
      }>;
    };
  }, disabledRules);
  const serious = result.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  return serious.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.slice(0, 3).map((node) => ({
      target: node.target,
      failureSummary: node.failureSummary?.slice(0, 200),
    })),
  })) satisfies AxeViolation[];
}

function describe(violations: AxeViolation[], context: string): string {
  if (violations.length === 0) return `${context}: 无 serious/critical 违规`;
  return violations
    .map(
      (violation) =>
        `${context} → ${violation.id}(${violation.impact}): ${violation.help} @ ${violation.nodes
          .map((node) => node.target.join(' '))
          .join(' ; ')}`,
    )
    .join('\n');
}

test.describe('自动化无障碍扫描（axe-core）', () => {
  test('电影墙 / 详情抽屉 / 添加对话框 / 深色主题无 serious·critical 违规', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      // 1) 电影墙（默认视图）
      expect(
        await runAxe(page, 'movies'),
        describe(await runAxe(page, 'movies'), 'movies'),
      ).toEqual([]);

      // 2) 详情抽屉（查看 + 编辑两态：表单标签/aria 描述接线都在点上）
      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      const drawerViolations = await runAxe(page, 'drawer');
      expect(drawerViolations, describe(drawerViolations, 'drawer')).toEqual([]);
      // 抽屉内「新建标注」展开态（标注区只在查看态渲染）：内联输入必须有可访问名
      await page.locator('.mv-drawer').getByRole('button', { name: '＋ 新建标注' }).click();
      await expect(page.getByPlaceholder(/标注名/)).toBeVisible();
      const markCreateViolations = await runAxe(page, 'drawer-mark-create');
      expect(markCreateViolations, describe(markCreateViolations, 'drawer-mark-create')).toEqual(
        [],
      );
      // 新建标注表单没有「取消」（提交按钮为「创建并打标」），直接进入编辑态继续扫
      await page.locator('.mv-drawer').getByRole('button', { name: '编辑' }).click();
      await page.waitForTimeout(300);
      const editViolations = await runAxe(page, 'drawer-edit');
      expect(editViolations, describe(editViolations, 'drawer-edit')).toEqual([]);
      await page.locator('.mv-drawer').getByRole('button', { name: '取消' }).click();
      const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
      if (await discard.isVisible().catch(() => false)) {
        await discard.getByRole('button', { name: '放弃修改' }).click();
      }
      await page.locator('.mv-drawer').getByRole('button', { name: '关闭' }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 3) 添加条目对话框
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      const dialogViolations = await runAxe(page, 'create-dialog');
      expect(dialogViolations, describe(dialogViolations, 'create-dialog')).toEqual([]);
      // 下拉展开态：listbox / option / aria-activedescendant 是 ARIA 最密集的组合
      await page.locator('#mv-create-kind').click();
      await expect(page.locator('[role="listbox"]')).toBeVisible();
      const listboxViolations = await runAxe(page, 'create-select-open');
      expect(listboxViolations, describe(listboxViolations, 'create-select-open')).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.locator('[role="listbox"]')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();

      // 4) 标注管理对话框（列表 + 行内表单）
      await page.getByRole('button', { name: '管理标注' }).click();
      const marksDialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(marksDialog).toBeVisible();
      const marksViolations = await runAxe(page, 'marks-dialog');
      expect(marksViolations, describe(marksViolations, 'marks-dialog')).toEqual([]);
      // 行内编辑态：输入框与颜色选择器都要有可访问名
      await marksDialog.getByRole('button', { name: '重命名' }).first().click();
      await marksDialog.locator('input[type="text"]').first().fill('雨夜重看');
      const marksEditViolations = await runAxe(page, 'marks-dialog-edit');
      expect(marksEditViolations, describe(marksEditViolations, 'marks-dialog-edit')).toEqual([]);
      await marksDialog.getByRole('button', { name: '取消' }).first().click();
      // 删除一个标注 → 二次确认 → 确认后触发成功 toast（transient live region 状态）
      await marksDialog.getByRole('button', { name: '删除' }).first().click();
      await confirmDeleteMark(page);
      await expect(page.locator('[data-toast-item]').first()).toBeVisible({
        timeout: 15_000,
      });
      const marksToastViolations = await runAxe(page, 'marks-toast');
      expect(marksToastViolations, describe(marksToastViolations, 'marks-toast')).toEqual([]);
      await marksDialog.getByRole('button', { name: '关闭' }).click();
      await expect(marksDialog).toBeHidden();

      // 5) 空筛选态（EmptyState + 清除筛选动作）
      // 先等 marks toast 自动消失：toast 行动按钮的淡出/禁用态会引入瞬时对比度噪声。
      await expect(page.locator('[data-toast-item]')).toHaveCount(0, { timeout: 15_000 });
      await openMediaFilters(page);
      await page.locator('.mv-filter-dialog input').first().fill('zzzz-no-match');
      await closeMediaFilters(page);
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(0);
      const emptyViolations = await runAxe(page, 'empty-filtered');
      expect(emptyViolations, describe(emptyViolations, 'empty-filtered')).toEqual([]);
      await page.getByRole('button', { name: '清除筛选条件' }).first().click();
      await page.waitForTimeout(500);

      // 6) 深色主题
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(400);
      const darkViolations = await runAxe(page, 'movies-dark');
      expect(darkViolations, describe(darkViolations, 'movies-dark')).toEqual([]);

      // 6.5) 强制色模式：颜色被系统接管后，结构与名称仍须成立
      await page.emulateMedia({ forcedColors: 'active' });
      await page.waitForTimeout(400);
      // 强制色模式下配色由 UA 接管，对比度规则会拿系统色误报 —— 只扫结构/名称
      const forcedViolations = await runAxe(page, 'movies-forced-colors', ['color-contrast']);
      expect(forcedViolations, describe(forcedViolations, 'movies-forced-colors')).toEqual([]);
      await page.emulateMedia({ forcedColors: 'none' });
      await page.waitForTimeout(300);

      // 7) 英文界面（html lang / 可访问名联动）
      await setLocale(page, 'en');
      await page.waitForTimeout(600);
      const enViolations = await runAxe(page, 'movies-en');
      expect(enViolations, describe(enViolations, 'movies-en')).toEqual([]);
      await setLocale(page, 'zh-CN');
      await page.waitForTimeout(400);

      // 8) 390 窄屏（换行/触控目标）
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(500);
      const narrowViolations = await runAxe(page, 'movies-390');
      expect(narrowViolations, describe(narrowViolations, 'movies-390')).toEqual([]);

      // 8.5) 深色主题下的抽屉（浮层 + 深色令牌组合）
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light';
        document.documentElement.classList.remove('dark');
      });
      await page.waitForTimeout(300);
      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(400);
      const drawerDarkViolations = await runAxe(page, 'drawer-dark');
      expect(drawerDarkViolations, describe(drawerDarkViolations, 'drawer-dark')).toEqual([]);
      await page.locator('.mv-drawer').getByRole('button', { name: '关闭' }).click();
      await expect(page.locator('.mv-drawer')).toBeHidden();

      // 9) 640px ≈ 200% 缩放（WCAG 1.4.4 的 axe 侧兜底）
      await page.setViewportSize({ width: 640, height: 480 });
      await page.waitForTimeout(500);
      const zoomViolations = await runAxe(page, 'movies-200pct');
      expect(zoomViolations, describe(zoomViolations, 'movies-200pct')).toEqual([]);
    } finally {
      teardown(booted);
    }
  });

  test('记录镜像：表格 / 记录详情对话框无 serious·critical 违规', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table')).toBeVisible({ timeout: 15_000 });
      const tableViolations = await runAxe(page, 'records');
      expect(tableViolations, describe(tableViolations, 'records')).toEqual([]);
      // 筛选无结果：空态与「清除筛选」动作的可读性
      await page.locator('.filters input[type="search"]').fill('zzzz-no-match');
      await expect(page.getByText(/暂无|没有/).first()).toBeVisible({ timeout: 15_000 });
      const emptyViolations = await runAxe(page, 'records-filtered-empty');
      expect(emptyViolations, describe(emptyViolations, 'records-filtered-empty')).toEqual([]);
      await page.locator('.filters input[type="search"]').fill('');
      await page.waitForTimeout(500);

      await page.locator('.records tbody tr').first().click();
      const detail = page.getByRole('dialog');
      await expect(detail).toBeVisible();
      const detailViolations = await runAxe(page, 'record-dialog');
      expect(detailViolations, describe(detailViolations, 'record-dialog')).toEqual([]);
    } finally {
      teardown(booted);
    }
  });

  test('错误态横幅（接口失败）无 serious·critical 违规', async ({ page }) => {
    const booted = await boot('movies');
    try {
      // 让数据面请求全部失败：壳与错误横幅仍要可被读屏理解
      await page.route('**/api/**', (route) => route.abort('failed'));
      await page.goto(`${booted.base}/`, { waitUntil: 'domcontentloaded' });
      const alert = page.locator('main [role="alert"]').first();
      await expect(alert).toBeVisible({ timeout: 15_000 });
      const violations = await runAxe(page, 'error-banner');
      expect(violations, describe(violations, 'error-banner')).toEqual([]);
    } finally {
      teardown(booted);
    }
  });

  test('数据仓库：概览 / 检索结果 / 深色 / 窄屏无 serious·critical 违规', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="warehouse"]').click();
      await expect(page.locator('.wh-stat')).toHaveCount(6);
      const overviewViolations = await runAxe(page, 'warehouse');
      expect(overviewViolations, describe(overviewViolations, 'warehouse')).toEqual([]);

      // 检索调用表单：label/description/live region 全部接线后的结果态
      await page.locator('.wh-search input[type="search"]').fill('星际');
      await page.getByRole('button', { name: '检索' }).click();
      await expect(page.locator('.wh-result')).toHaveCount(1);
      const resultViolations = await runAxe(page, 'warehouse-results');
      expect(resultViolations, describe(resultViolations, 'warehouse-results')).toEqual([]);

      // 空态（action 按钮在 EmptyState 插槽内）
      await page.locator('.wh-search input[type="search"]').fill('zzzz-no-match');
      await page.getByRole('button', { name: '检索' }).click();
      await expect(page.getByText('没有匹配结果')).toBeVisible({ timeout: 15_000 });
      const emptyViolations = await runAxe(page, 'warehouse-empty');
      expect(emptyViolations, describe(emptyViolations, 'warehouse-empty')).toEqual([]);

      // 深色 + 窄屏（分布条与结果卡换行）
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(300);
      const darkViolations = await runAxe(page, 'warehouse-dark');
      expect(darkViolations, describe(darkViolations, 'warehouse-dark')).toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(400);
      const narrowViolations = await runAxe(page, 'warehouse-390');
      expect(narrowViolations, describe(narrowViolations, 'warehouse-390')).toEqual([]);
    } finally {
      teardown(booted);
    }
  });

  test.describe('校验错误态无障碍', () => {
    test('创建/编辑/标注校验错误出现时也无可访问性违规', async ({ page }) => {
      const booted = await boot('movies');
      try {
        await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
        await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

        // 1) 创建对话框：空提交后的字段错误态
        await page.getByRole('button', { name: '＋ 添加条目' }).click();
        const createDialog = page.getByRole('dialog', { name: '添加条目' });
        await expect(createDialog).toBeVisible();
        await createDialog.getByRole('button', { name: '创建', exact: true }).click();
        await expect(createDialog.getByText('请填写标题')).toBeVisible();
        // 深色：错误文案/边框对比度同样要过 axe
        await page.evaluate(() => {
          document.documentElement.dataset.theme = 'dark';
          document.documentElement.classList.add('dark');
        });
        await page.waitForTimeout(250);
        const createErrorsDark = await runAxe(page, 'create-dialog-errors-dark');
        expect(createErrorsDark, describe(createErrorsDark, 'create-dialog-errors-dark')).toEqual(
          [],
        );
        await page.evaluate(() => {
          document.documentElement.dataset.theme = 'light';
          document.documentElement.classList.remove('dark');
        });
        await page.waitForTimeout(200);
        const createErrors = await runAxe(page, 'create-dialog-errors');
        expect(createErrors, describe(createErrors, 'create-dialog-errors')).toEqual([]);
        await page.keyboard.press('Escape');
        const discardCreate = page.getByRole('dialog', { name: '放弃填写的内容？' });
        if (await discardCreate.count()) {
          await discardCreate.getByRole('button', { name: '放弃填写' }).click();
        }
        await expect(createDialog).toBeHidden();

        // 2) 详情抽屉：数字字段错误态
        await page.locator('.mv-wall .mv-card').first().click();
        const drawer = page.locator('.mv-drawer');
        await expect(drawer).toBeVisible();
        await drawer.getByRole('button', { name: '编辑' }).click();
        await page.locator('#mv-year').fill('1500');
        await drawer.getByRole('button', { name: '保存' }).click();
        await expect(drawer.getByText('年份需为 1800–2200 之间的整数')).toBeVisible();
        const drawerErrors = await runAxe(page, 'drawer-edit-errors');
        expect(drawerErrors, describe(drawerErrors, 'drawer-edit-errors')).toEqual([]);
        await drawer.getByRole('button', { name: '取消' }).click();
        // 脏状态取消 ⇒ 先弹「放弃未保存的修改？」确认，确认后才退出编辑
        const discardEdit = page.getByRole('dialog', { name: '放弃未保存的修改？' });
        await expect(discardEdit).toBeVisible();
        await discardEdit.getByRole('button', { name: '放弃修改' }).click();
        await expect(page.locator('#mv-title')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();

        // 3) 标注管理：空名内联错误态
        await page.getByRole('button', { name: '管理标注' }).click();
        const marksDialog = page.getByRole('dialog', { name: '管理标注' });
        await expect(marksDialog).toBeVisible();
        await marksDialog.getByRole('button', { name: '重命名' }).first().click();
        const renameInput = marksDialog.locator('input[type="text"]').first();
        await renameInput.fill('');
        await marksDialog.getByRole('button', { name: '保存' }).click();
        await expect(marksDialog.getByText('标注名不能为空')).toBeVisible();
        const marksErrors = await runAxe(page, 'marks-dialog-errors');
        expect(marksErrors, describe(marksErrors, 'marks-dialog-errors')).toEqual([]);
        await page.evaluate(() => {
          document.documentElement.dataset.theme = 'dark';
          document.documentElement.classList.add('dark');
        });
        await page.waitForTimeout(250);
        const marksErrorsDark = await runAxe(page, 'marks-dialog-errors-dark');
        expect(marksErrorsDark, describe(marksErrorsDark, 'marks-dialog-errors-dark')).toEqual([]);
      } finally {
        teardown(booted);
      }
    });
  });

  test('剧集详情/分集编辑器：浅色与深色无 serious·critical 违规', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const image =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const created = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'tv',
          title: '黑镜',
          posterUrl: image,
          seasons: [
            {
              number: 1,
              title: '第一季',
              episodeCount: 2,
              status: 2,
              posterUrl: image,
              episodes: [
                { number: 1, title: '国歌', status: 2, posterUrl: image },
                { number: 2, title: '一千五百万的价值', status: 0, posterUrl: image },
              ],
            },
            {
              number: 0,
              title: '特别篇',
              episodeCount: 1,
              posterUrl: image,
              episodes: [{ number: 1, title: '白色圣诞', status: 0, posterUrl: image }],
            },
          ],
        }),
      });
      expect(created.status).toBe(201);

      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      const viewViolations = await runAxe(page, 'tv-drawer');
      expect(viewViolations, describe(viewViolations, 'tv-drawer')).toEqual([]);

      await drawer.getByRole('button', { name: '编辑' }).click();
      await page.waitForTimeout(300);
      const editViolations = await runAxe(page, 'tv-drawer-edit');
      expect(editViolations, describe(editViolations, 'tv-drawer-edit')).toEqual([]);

      await drawer.locator('[data-episodes-toggle]').first().click();
      await expect(drawer.locator('[data-episode-editor]')).toBeVisible();
      const episodesViolations = await runAxe(page, 'tv-episode-editor');
      expect(episodesViolations, describe(episodesViolations, 'tv-episode-editor')).toEqual([]);

      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(400);
      const darkViolations = await runAxe(page, 'tv-drawer-dark');
      expect(darkViolations, describe(darkViolations, 'tv-drawer-dark')).toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});
