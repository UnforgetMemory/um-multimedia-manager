/**
 * 剧集状态一致性 e2e：显式季状态与逐集明细的冲突提示/同步。
 * 独立于 web-media-kinds（该文件已到 600 行尺寸门禁），保持单一职责。
 */
import { test, expect } from '@playwright/test';
import { boot, confirmSave, teardown } from './ui-probe-helpers';

const createMedia = async (
  base: string,
  kind: string,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<string> => {
  const response = await fetch(`${base}/api/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, title, ...extra }),
  });
  expect(response.status, `POST /api/media ${kind} -> ${response.status}`).toBeLessThan(300);
  const body = (await response.json()) as { media: { id: string } };
  return body.media.id;
};

test.describe('剧集状态一致性', () => {
  test('季状态看过但逐集未全看：反向提示并同步全部集', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            status: 2,
            episodes: [
              { number: 1, status: 2 },
              { number: 2, status: 0 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.locator('[data-season="1"]').click();
      const gap = drawer.locator('[data-season-episode-gap]');
      await expect(gap).toBeVisible();
      await expect(gap).toContainText('仍有 1 集未看');
      await gap.getByRole('button', { name: '同步全部集为看过' }).click();
      await expect(gap).toBeHidden({ timeout: 10_000 });
      await expect(drawer.locator('[data-episode="2"]')).toContainText('看过');
      await drawer.locator('[data-season-back]').click();
      await expect(drawer.locator('[data-season="1"]')).toContainText('已看 2/2 集');
      await expect(drawer.locator('.tv-series-summary')).toContainText('1/1 季');
    } finally {
      teardown(booted);
    }
  });

  test('分集元数据编辑：标题保存后集墙显示新标题', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            episodes: [
              { number: 1, title: '旧标题', status: 0 },
              { number: 2, title: '第二集', status: 0 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.locator('[data-episodes-toggle]').first().click();
      const editor = drawer.locator('[data-episode-editor]');
      await expect(editor).toBeVisible();
      await expect(editor.locator('.mv-episode-edit-row')).toHaveCount(2);
      await editor.getByRole('textbox', { name: '集标题' }).first().fill('新标题');
      await editor.getByRole('combobox', { name: '集状态' }).first().click();
      await page.getByRole('option', { name: '看过' }).click();
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await drawer.locator('[data-season="1"]').click();
      await expect(drawer.locator('[data-episode="1"]')).toContainText('新标题', {
        timeout: 10_000,
      });
      await expect(drawer.locator('[data-episode="1"]')).toContainText('看过');
    } finally {
      teardown(booted);
    }
  });

  test('分集编辑器分页：大季只渲染当前页，翻页可编辑后续集', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 25,
            episodes: Array.from({ length: 25 }, (_, index) => ({
              number: index + 1,
              title: `第 ${index + 1} 集`,
              status: 0,
            })),
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.locator('[data-episodes-toggle]').first().click();
      const editor = drawer.locator('[data-episode-editor]');
      await expect(editor.locator('.mv-episode-edit-row')).toHaveCount(20);
      await expect(editor.locator('.mv-episode-page-label')).toContainText('第 1/2 页');
      await editor.getByRole('button', { name: /下一页/ }).click();
      await expect(editor.locator('.mv-episode-edit-row')).toHaveCount(5, { timeout: 10_000 });
      await expect(editor.locator('.mv-episode-page-label')).toContainText('第 2/2 页');
      await expect(editor.getByRole('textbox', { name: '集标题' }).first()).toHaveValue('第 21 集');
    } finally {
      teardown(booted);
    }
  });

  test('320px 分集编辑器：分页/批量/输入不横向溢出', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.setViewportSize({ width: 320, height: 720 });
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 22,
            episodes: Array.from({ length: 22 }, (_, index) => ({
              number: index + 1,
              title: `第 ${index + 1} 集`,
              status: 0,
            })),
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.locator('[data-episodes-toggle]').first().click();
      const editor = drawer.locator('[data-episode-editor]');
      await expect(editor).toBeVisible();
      await expect(editor.locator('.mv-episode-edit-row')).toHaveCount(20);
      const pageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(pageOverflow, '页面不得横向溢出').toBeLessThanOrEqual(1);
      const drawerOverflow = await drawer.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );
      expect(drawerOverflow, '抽屉内部不得横向溢出').toBeLessThanOrEqual(1);
      await expect(editor.locator('[data-episode-page-watched]')).toBeVisible();
      await expect(editor.locator('[data-episode-page-unwatched]')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });

  test('分集编辑器键盘：Enter 展开分集，Tab 可达首个集标题输入', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '黑镜', {
        seasons: [
          {
            number: 1,
            title: '第一季',
            episodeCount: 2,
            episodes: [
              { number: 1, title: '国歌', status: 0 },
              { number: 2, title: '一千五百万的价值', status: 0 },
            ],
          },
        ],
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '黑镜' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();

      const toggle = drawer.locator('[data-episodes-toggle]').first();
      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(drawer.locator('[data-episode-editor]')).toBeVisible();
      // 展开后自动聚焦首个集标题输入（无需 Tab 穿越整季输入链）
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', '集标题');
    } finally {
      teardown(booted);
    }
  });

  test('近上限大季（约 2.5MB 元数据）：编辑不误报、保存成功', async ({ page }) => {
    const booted = await boot('movies');
    try {
      const poster = (ch: string) => `https://image.example/${ch.repeat(1500)}`;
      // 8 季 × 200 集，每集带长海报 → seasons 序列化约 2.5MB（契约上限 3MB 内、body 4MB 内）
      const seasons = Array.from({ length: 8 }, (_, seasonIndex) => ({
        number: seasonIndex + 1,
        title: `第 ${seasonIndex + 1} 季`,
        episodeCount: 200,
        posterUrl: poster('s'),
        episodes: Array.from({ length: 200 }, (_, episodeIndex) => ({
          number: episodeIndex + 1,
          title: `第 ${episodeIndex + 1} 集`,
          status: 0,
          posterUrl: poster('e'),
        })),
      }));
      const created = await fetch(`${booted.base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'tv', title: '近上限剧集', seasons }),
      });
      expect(created.status, '契约上限内的形状必须能写入（不得 413）').toBe(201);

      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '近上限剧集' }).click();
      const drawer = page.locator('.mv-drawer');
      await drawer.getByRole('button', { name: '编辑' }).click();

      // 未超预算 → 不得出现体积告警
      await expect(drawer.locator('[role="alert"]')).toHaveCount(0);
      await expect(drawer.locator('.mv-season-item').first()).toBeVisible();

      // 保存（PATCH 同样的 2.5MB 负载）必须成功
      await drawer.getByRole('button', { name: '保存' }).click();
      const confirm = page.getByRole('dialog', { name: /保存/ });
      if (await confirm.isVisible().catch(() => false)) {
        await confirm.getByRole('button', { name: '保存' }).click();
      }
      await expect(page.locator('[data-toast-item]'), '大负载保存成功').toBeVisible({
        timeout: 20_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('删除季不串状态：展开/翻页记忆跟随季号而非索引', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await createMedia(booted.base, 'tv', '三季剧', {
        seasons: [1, 2, 3].map((number) => ({
          number,
          title: `第 ${number} 季`,
          episodeCount: 25,
          episodes: Array.from({ length: 25 }, (_, index) => ({
            number: index + 1,
            title: `S${number}E${index + 1}`,
            status: 0,
          })),
        })),
      });
      await page.goto(`${booted.base}/`, { waitUntil: 'load' });
      await page.getByRole('group', { name: '类型' }).getByRole('button', { name: '剧集' }).click();
      await page.locator('.mv-card', { hasText: '三季剧' }).click();
      const drawer = page.locator('.mv-drawer');
      await drawer.getByRole('button', { name: '编辑' }).click();

      const items = drawer.locator('.mv-season-item');
      await expect(items).toHaveCount(3);

      // 展开第 3 季并翻到第 2 页（25 集 → 2 页：首页 20 行，次页 5 行）
      await items.nth(2).locator('[data-episodes-toggle]').click();
      const third = items.nth(2);
      await expect(third.locator('[data-episode-editor]')).toBeVisible();
      await expect(third.locator('.mv-episode-edit-row')).toHaveCount(20);
      await third
        .locator('.mv-episode-pagination')
        .getByRole('button', { name: /下一页/ })
        .click();
      await expect(third.locator('.mv-episode-edit-row')).toHaveCount(5, { timeout: 10_000 });

      // 删除第 1 季：索引整体前移，第 3 季变成索引 1
      await items.nth(0).getByRole('button', { name: '删除', exact: true }).click();
      await expect(items).toHaveCount(2);

      // 第 3 季仍应保持展开（旧实现会把状态套到第 2 季）
      await expect(
        items.nth(1).locator('.mv-season-number input'),
        '第 3 季仍在索引 1',
      ).toHaveValue('3');
      await expect(items.nth(1).locator('[data-episode-editor]'), '第 3 季仍展开').toBeVisible();
      await expect(items.nth(0).locator('[data-episode-editor]'), '第 2 季不应被展开').toHaveCount(
        0,
      );
    } finally {
      teardown(booted);
    }
  });
});
