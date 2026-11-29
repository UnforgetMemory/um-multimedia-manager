import { test, expect } from '@playwright/test';
import { boot, confirmDeleteMark, confirmSave, teardown } from './ui-probe-helpers';

/**
 * 写操作网络失败时的健壮性。
 *
 * 三个真实缺陷的共同点：异步 API 调用失败时，错误横幅渲染在**模态框后面**，
 * 用户看不到失败、输入还会丢（标注改名/删除曾直接静默关闭编辑态；创建条目同理）。
 * 修复后统一为：失败在对话框/抽屉内给 `role="alert"` 内联错误、保留输入与状态、可重试。
 */
test.describe('写操作网络失败', () => {
  test('标注改名/删除失败：对话框内反馈、输入保留、可重试', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await page.getByRole('button', { name: '管理标注' }).click();
      const dialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(dialog).toBeVisible();

      // 改名失败
      await page.route('**/api/marks/**', (route) =>
        route.request().method() === 'PATCH' ? route.abort('failed') : route.continue(),
      );
      await dialog.getByRole('button', { name: '重命名' }).first().click();
      const renameInput = dialog.locator('input[type="text"]').first();
      await expect(renameInput).toBeFocused();
      await renameInput.fill('失败保留的标注名');
      await dialog.getByRole('button', { name: '保存' }).click();

      const inlineAlert = dialog.locator('[role="alert"]');
      await expect(inlineAlert, '改名失败在对话框内给错误').toBeVisible({ timeout: 15_000 });
      await expect(inlineAlert).toContainText('标注保存失败');
      await expect(renameInput, '失败后保留编辑态').toBeVisible();
      await expect(renameInput).toHaveValue('失败保留的标注名');

      await page.unroute('**/api/marks/**');
      await dialog.getByRole('button', { name: '保存' }).click();
      await expect(dialog.locator('input[type="text"]')).toHaveCount(0, { timeout: 15_000 });
      await expect(dialog.getByText('失败保留的标注名')).toBeVisible();

      // 删除失败
      const rowCountBefore = await dialog.locator('.mv-row').count();
      await page.route('**/api/marks/**', (route) =>
        route.request().method() === 'DELETE' ? route.abort('failed') : route.continue(),
      );
      await dialog.getByRole('button', { name: '删除' }).first().click();
      // 删除现在有二次确认：点行内删除 → 确认框 → 确认后才真正发 DELETE
      await confirmDeleteMark(page);
      await expect(dialog.locator('[role="alert"]'), '删除失败在对话框内给错误').toBeVisible({
        timeout: 15_000,
      });
      await expect(dialog.locator('[role="alert"]')).toContainText('标注删除失败');
      await expect(dialog.locator('.mv-row'), '失败后行不消失').toHaveCount(rowCountBefore);

      await page.unroute('**/api/marks/**');
      // 失败 toast 带「重试」：点击后用同一 mark 重放删除（无需再找行/确认）
      const retryButton = page
        .locator('[data-toast-item]')
        .getByRole('button', { name: '重试', exact: true })
        .last();
      await expect(retryButton, '删除失败 toast 带重试').toBeVisible({ timeout: 10_000 });
      await retryButton.click();
      await expect(dialog.locator('.mv-row'), '重试后行被删除').toHaveCount(rowCountBefore - 1, {
        timeout: 15_000,
      });
      await expect(dialog.locator('[role="alert"]'), '成功重试后错误条清除').toHaveCount(0);
    } finally {
      teardown(booted);
    }
  });

  test('电影保存失败：抽屉内错误可见、编辑态与输入保留，可重试', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await page.locator('#mv-title').fill('保存失败保留标题');

      await page.route('**/api/media/**', (route) =>
        route.request().method() === 'PATCH' ? route.abort('failed') : route.continue(),
      );
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);

      const drawerAlert = drawer.locator('[role="alert"]');
      await expect(drawerAlert, '保存失败在抽屉内给错误').toBeVisible({ timeout: 15_000 });
      await expect(page.locator('#mv-title'), '失败后仍在编辑态且输入保留').toHaveValue(
        '保存失败保留标题',
      );

      await page.unroute('**/api/media/**');
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(drawer.locator('h2'), '重试后保存生效').toHaveText('保存失败保留标题', {
        timeout: 15_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('创建条目失败：对话框内错误可见、表单保留，可重试', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      await page.locator('#mv-create-title').fill('创建失败保留的条目');
      await page.locator('#mv-create-provider').fill('888888');

      await page.route('**/api/media**', (route) =>
        route.request().method() === 'POST' ? route.abort('failed') : route.continue(),
      );
      await dialog.getByRole('button', { name: '创建', exact: true }).click();

      const inlineAlert = dialog.locator('[role="alert"]');
      await expect(inlineAlert, '创建失败在对话框内给错误').toBeVisible({ timeout: 15_000 });
      await expect(page.locator('#mv-create-title'), '失败后表单保留').toHaveValue(
        '创建失败保留的条目',
      );
      await expect(dialog, '失败后对话框不关闭').toBeVisible();

      await page.unroute('**/api/media**');
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      await expect(page.locator('.mv-wall .mv-card'), '重试后入墙').toHaveCount(3, {
        timeout: 15_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('创建响应丢失后重试：复用 operationId，不重复建条目', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await page.locator('#mv-create-title').fill('响应丢失幂等条目');
      await page.locator('#mv-create-provider').fill('770077');

      const operationIds: string[] = [];
      let posts = 0;
      await page.route('**/api/media**', async (route) => {
        if (route.request().method() !== 'POST') {
          await route.continue();
          return;
        }
        posts += 1;
        const body = route.request().postDataJSON() as { operationId?: string };
        operationIds.push(body.operationId ?? '');
        if (posts === 1) {
          // 服务端已收到并落库，但响应在客户端丢失
          await route.fetch();
          await route.abort('failed');
          return;
        }
        await route.continue();
      });

      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      await expect(dialog.locator('[role="alert"]')).toBeVisible({ timeout: 15_000 });
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(3);
      await expect(page.locator('.mv-wall .mv-card', { hasText: '响应丢失幂等条目' })).toHaveCount(
        1,
      );
      expect(operationIds).toHaveLength(2);
      expect(operationIds[0]).toBeTruthy();
      expect(operationIds[1]).toBe(operationIds[0]);
      await page.unroute('**/api/media**');
    } finally {
      teardown(booted);
    }
  });

  test('打标失败：抽屉内错误可见、选中态不变，可重试', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      const chip = drawer.locator('button[aria-pressed]').first();
      const before = await chip.getAttribute('aria-pressed');

      await page.route('**/api/media/*/marks', (route) => route.abort('failed'));
      await chip.click();
      const alert = drawer.locator('[role="alert"]');
      await expect(alert, '打标失败在抽屉内给错误').toBeVisible({ timeout: 15_000 });
      await expect(chip, '失败后选中态不变').toHaveAttribute('aria-pressed', before ?? 'false');

      await page.unroute('**/api/media/*/marks');
      await chip.click();
      await expect(chip, '重试后选中态切换').not.toHaveAttribute(
        'aria-pressed',
        before ?? 'false',
        {
          timeout: 15_000,
        },
      );
    } finally {
      teardown(booted);
    }
  });

  test('标注创建响应丢失：重试复用 operationId，不重复建定义', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();

      const operationIds: string[] = [];
      let posts = 0;
      await page.route('**/api/marks', async (route) => {
        if (route.request().method() !== 'POST') {
          await route.continue();
          return;
        }
        posts += 1;
        const body = route.request().postDataJSON() as { operationId?: string };
        operationIds.push(body.operationId ?? '');
        if (posts === 1) {
          // 服务端已创建，但响应丢失
          await route.fetch();
          await route.abort('failed');
          return;
        }
        await route.continue();
      });

      await drawer.getByRole('button', { name: '＋ 新建标注' }).click();
      const markInput = drawer.locator('input[placeholder*="标注名"]').first();
      await markInput.fill('响应丢失的标注');
      await markInput.press('Enter');
      await expect(drawer.locator('[role="alert"]')).toBeVisible({ timeout: 15_000 });
      await markInput.press('Enter');
      await expect(
        drawer.getByRole('button', { name: '响应丢失的标注', pressed: true }),
      ).toBeVisible({ timeout: 15_000 });
      await expect(drawer.getByRole('button', { name: '响应丢失的标注' })).toHaveCount(1);
      expect(operationIds).toHaveLength(2);
      expect(operationIds[0]).toBeTruthy();
      expect(operationIds[1]).toBe(operationIds[0]);
      await page.unroute('**/api/marks');
    } finally {
      teardown(booted);
    }
  });

  test('新建标注并打标失败：错误可见、名称保留，可重试', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();

      await page.route('**/api/marks', (route) =>
        route.request().method() === 'POST' ? route.abort('failed') : route.continue(),
      );
      await drawer.getByRole('button', { name: '＋ 新建标注' }).click();
      const markInput = drawer.locator('input[placeholder*="标注名"]').first();
      await markInput.fill('失败保留的新标注');
      await markInput.press('Enter');

      const alert = drawer.locator('[role="alert"]');
      await expect(alert, '新建标注失败在抽屉内给错误').toBeVisible({ timeout: 15_000 });
      await expect(markInput, '失败后名称保留').toHaveValue('失败保留的新标注');

      await page.unroute('**/api/marks');
      await markInput.press('Enter');
      await expect(
        drawer.getByRole('button', { name: '失败保留的新标注', pressed: true }),
        '重试后新标注已打上',
      ).toBeVisible({ timeout: 15_000 });
    } finally {
      teardown(booted);
    }
  });
});
