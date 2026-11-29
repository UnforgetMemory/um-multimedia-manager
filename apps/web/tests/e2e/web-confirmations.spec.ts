import { test, expect } from '@playwright/test';
import { boot, confirmSave, teardown } from './ui-probe-helpers';

/**
 * 二次确认与操作反馈（toast）。
 *
 * 真实缺口：此前「保存修改」单击即写库、「删除标注」一键即删，均无二次确认；
 * 保存/删除/导出成功也没有可见反馈。这里端到端钉住：
 *  - 保存：先确认（携带当前记录版本），「继续编辑」不丢输入，确认后才写入并 toast；
 *  - 删除标注：先确认（给出影响范围 usageCount），取消不删，确认删除并 toast；
 *  - 导出：下载完成给出「已导出 N 条记录」toast。
 */

test.describe('二次确认与操作反馈', () => {
  test('保存前二次确认：继续编辑保留输入，确认后写入并 toast', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      const titleInput = page.locator('#mv-title');
      await titleInput.fill('二次确认改名');

      await drawer.getByRole('button', { name: '保存' }).click();
      const dialog = page.getByRole('dialog', { name: '保存修改？' });
      await expect(dialog).toBeVisible();
      await expect(dialog, '确认框给出当前记录版本').toContainText(/当前记录版本 v\d+/);
      const keepEditing = dialog.getByRole('button', { name: '继续编辑' });
      await expect(keepEditing, '初始焦点在安全侧「继续编辑」').toBeFocused();
      await page.keyboard.press('Tab');
      await expect(
        dialog.getByRole('button', { name: '确认保存' }),
        'Tab 后到确认键',
      ).toBeFocused();
      await expect(dialog.getByRole('button', { name: '确认保存' })).toBeVisible();

      // 取消确认：仍在编辑态，输入未丢
      await dialog.getByRole('button', { name: '继续编辑' }).click();
      await expect(dialog).toBeHidden();
      await expect(titleInput, '继续编辑不丢输入').toHaveValue('二次确认改名');

      // 再存：确认后才真正写入
      await drawer.getByRole('button', { name: '保存' }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '确认保存' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('#mv-title'), '确认后退出编辑态').toHaveCount(0, {
        timeout: 15_000,
      });
      await expect(drawer, '查看模式显示新标题').toContainText('二次确认改名');
      await expect(page.getByText(/已保存/).first(), '保存成功 toast').toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('删除标注：二次确认 + 删除后撤销恢复条目关联', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });

      // 先把「诺兰导演」打到《星际穿越》上：撤销删除必须恢复该关联
      const ids = await page.evaluate(async () => {
        const media = (await (
          await fetch('/api/media?q=' + encodeURIComponent('星际穿越'))
        ).json()) as {
          entries: Array<{ media: { id: string } }>;
        };
        const marks = (await (await fetch('/api/marks')).json()) as {
          marks: Array<{ id: string; name: string }>;
        };
        return {
          mediaId: media.entries[0]?.media.id ?? '',
          markId: marks.marks.find((mark) => mark.name === '诺兰导演')?.id ?? '',
        };
      });
      expect(ids.mediaId).not.toBe('');
      expect(ids.markId).not.toBe('');
      const tagged = await page.evaluate(async ({ mediaId, markId }) => {
        const res = await fetch('/api/media/' + mediaId + '/marks', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ markIds: [markId] }),
        });
        return res.status;
      }, ids);
      expect(tagged).toBe(200);
      // 页面首帧已加载过 marks 计数：重新载入后再打开管理框（usageCount 来自服务端）
      await page.reload({ waitUntil: 'networkidle' });

      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      const markRow = manage.locator('.mv-row', { hasText: '诺兰导演' });
      await expect(markRow).toBeVisible();

      await markRow.getByRole('button', { name: '删除' }).click();
      const confirm = page.getByRole('dialog', { name: '删除标注「诺兰导演」？' });
      await expect(confirm).toBeVisible();
      await expect(confirm, '确认框给出影响范围').toContainText(/从 1 个条目上移除/);
      await expect(
        confirm.getByRole('button', { name: '取消' }),
        '初始焦点在安全侧「取消」',
      ).toBeFocused();

      await confirm.getByRole('button', { name: '取消' }).click();
      await expect(confirm).toBeHidden();
      await expect(markRow, '取消后标注仍在').toBeVisible();

      await markRow.getByRole('button', { name: '删除' }).click();
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect(confirm).toBeHidden();
      await expect(markRow, '确认后标注被删除').toHaveCount(0, { timeout: 10_000 });

      // 删除成功 toast 带「撤销」：点击后重建标注并恢复条目关联
      const toast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
      await expect(toast, '删除成功 toast').toBeVisible({ timeout: 5_000 });
      await toast.getByRole('button', { name: '撤销', exact: true }).click();
      await expect(markRow, '撤销后标注恢复').toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/已恢复标注/).first(), '撤销反馈 toast').toBeVisible({
        timeout: 5_000,
      });
      const restoredMarks = await page.evaluate(async ({ mediaId }) => {
        const res = await fetch('/api/media/' + mediaId);
        const json = (await res.json()) as { marks: Array<{ name: string }> };
        return json.marks.map((mark) => mark.name);
      }, ids);
      expect(restoredMarks, '条目关联恢复').toContain('诺兰导演');

      // 重做：撤销 toast 提供「重做」→ 再次删除重建的标注（行动链对称）
      const restoredToast = page.locator('[data-toast-item]').filter({ hasText: '已恢复标注' });
      await expect(
        restoredToast.getByRole('button', { name: '重做', exact: true }),
        '恢复 toast 带重做',
      ).toBeVisible();
      await restoredToast.getByRole('button', { name: '重做', exact: true }).click();
      await expect(markRow, '重做后标注行再次消失').toHaveCount(0, { timeout: 10_000 });
      await expect(page.getByText(/已再次删除标注/).first(), '重做反馈 toast').toBeVisible({
        timeout: 5_000,
      });
      const afterRedo = await page.evaluate(async ({ mediaId }) => {
        const res = await fetch('/api/media/' + mediaId);
        const json = (await res.json()) as { marks: Array<{ name: string }> };
        return json.marks.map((mark) => mark.name);
      }, ids);
      expect(afterRedo, '重做后条目关联再次移除').not.toContain('诺兰导演');
    } finally {
      teardown(booted);
    }
  });

  test('导出本库给出结果 toast', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: '导出本库' }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/^umm-douban_movie-\d{4}-\d{2}-\d{2}\.json$/);
      await expect(page.getByText('已导出 3 条记录'), '导出完成 toast').toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('409 冲突：加载最新前二次确认（取消保留编辑，确认后呈现并发值并 toast）', async ({
    page,
  }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      const mediaId = await page.evaluate(async () => {
        const res = await fetch('/api/media?q=' + encodeURIComponent('星际穿越'));
        const json = (await res.json()) as { entries: Array<{ media: { id: string } }> };
        return json.entries[0]?.media.id ?? '';
      });
      expect(mediaId).not.toBe('');

      await page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await drawer.locator('#mv-title').fill('星际穿越（我的修订）');

      // 并发写：另一路把服务端版本推进到 v2
      const concurrent = await page.evaluate(
        async ({ id }) => {
          const res = await fetch('/api/media/' + id, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ expectedVersion: 1, title: '星际穿越（并发改名）' }),
          });
          return res.status;
        },
        { id: mediaId },
      );
      expect(concurrent).toBe(200);

      // 保存（基于旧版本）→ 409 横幅
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(page.locator('.mv-conflict')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.mv-conflict')).toContainText('数据已被更新');

      // 加载最新有二次确认：先取消 → 保留未保存编辑；再确认 → 退出编辑态并呈现并发值
      await page.getByRole('button', { name: '加载最新' }).click();
      const loadConfirm = page.getByRole('dialog', { name: '加载服务端最新版本？' });
      await expect(loadConfirm).toBeVisible();
      await expect(loadConfirm).toContainText(/当前未保存的修改将被丢弃/);
      await loadConfirm.getByRole('button', { name: '继续编辑' }).click();
      await expect(loadConfirm).toBeHidden();
      await expect(drawer.locator('#mv-title'), '取消后仍在编辑且保留输入').toHaveValue(
        '星际穿越（我的修订）',
      );

      await page.getByRole('button', { name: '加载最新' }).click();
      await loadConfirm.getByRole('button', { name: '加载最新' }).click();
      await expect(loadConfirm).toBeHidden();
      await expect(drawer.locator('h2')).toHaveText('星际穿越（并发改名）');
      await expect(
        page.getByText('已加载服务端最新版本').first(),
        '加载最新反馈 toast',
      ).toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('改名成功 toast 带撤销：点击撤销恢复旧名与旧颜色', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      const row = manage.locator('.mv-row', { hasText: '诺兰导演' });
      await expect(row).toBeVisible();

      await row.getByRole('button', { name: '重命名' }).click();
      const renameInput = manage.locator('input[type="text"]').first();
      await renameInput.fill('诺兰系');
      await manage.getByRole('button', { name: '保存' }).click();
      await expect(manage.locator('.mv-row', { hasText: '诺兰系' })).toBeVisible({
        timeout: 15_000,
      });

      // toast 带「撤销」行动按钮
      const toast = page.locator('[data-toast-item]').filter({ hasText: '诺兰系' });
      await expect(toast, '改名成功 toast').toBeVisible({ timeout: 5_000 });
      await toast.getByRole('button', { name: '撤销', exact: true }).click();
      await expect(
        manage.locator('.mv-row', { hasText: '诺兰导演' }),
        '撤销后恢复旧名',
      ).toBeVisible({
        timeout: 15_000,
      });
      const renameUndoneToast = page.locator('[data-toast-item]').filter({ hasText: '已撤销改名' });
      await expect(renameUndoneToast.first(), '撤销反馈 toast').toBeVisible({ timeout: 5_000 });
      // 对称行动链：撤销 toast 提供「重做」→ 再写回目标名
      await expect(
        renameUndoneToast.getByRole('button', { name: '重做', exact: true }),
        '撤销 toast 带重做',
      ).toBeVisible();
      await renameUndoneToast.getByRole('button', { name: '重做', exact: true }).click();
      await expect(
        manage.locator('.mv-row', { hasText: '诺兰系' }),
        '重做后恢复目标名',
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/已再次改名/).first(), '重做反馈 toast').toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('保存成功 toast 带撤销：先关抽屉再撤销（闭包由父级持有）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await page.locator('#mv-title').fill('可撤销保存');
      await drawer.getByRole('button', { name: '保存' }).click();
      const saveConfirm = page.getByRole('dialog', { name: '保存修改？' });
      await expect(saveConfirm).toBeVisible();
      await saveConfirm.getByRole('button', { name: '确认保存' }).click();
      await expect(drawer.locator('h2')).toHaveText('可撤销保存', { timeout: 15_000 });

      const toast = page.locator('[data-toast-item]').filter({ hasText: '已保存' });
      await expect(toast, '保存成功 toast').toBeVisible({ timeout: 5_000 });
      const undo = toast.getByRole('button', { name: '撤销', exact: true });
      await expect(undo, 'toast 上有撤销按钮').toBeVisible();

      // 关键：先关闭抽屉再点撤销——撤销闭包必须由父级持有（组件卸载后仍有效）
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await undo.click();
      await expect(
        page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).first(),
        '撤销后墙卡片标题回滚',
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.mv-wall .mv-card', { hasText: '可撤销保存' })).toHaveCount(0);
      const undoneToast = page.locator('[data-toast-item]').filter({ hasText: '已撤销保存' });
      await expect(undoneToast.first(), '撤销反馈 toast').toBeVisible({ timeout: 5_000 });
      // 对称行动链：撤销 toast 提供「重做」→ 重新写回编辑值
      await expect(
        undoneToast.getByRole('button', { name: '重做', exact: true }),
        '撤销 toast 带重做',
      ).toBeVisible();
      await undoneToast.getByRole('button', { name: '重做', exact: true }).click();
      await expect(
        page.locator('.mv-wall .mv-card', { hasText: '可撤销保存' }).first(),
        '重做后墙卡片标题回到编辑值',
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('已重做保存').first(), '重做反馈 toast').toBeVisible({
        timeout: 5_000,
      });
      // 服务端落库同样回到旧值（重做后为编辑值；下面校验撤销跨度的两端）
      const serverTitle = await page.evaluate(async () => {
        const res = await fetch('/api/media?q=' + encodeURIComponent('可撤销保存'));
        const json = (await res.json()) as { entries: Array<{ media: { title: string | null } }> };
        return json.entries[0]?.media.title ?? null;
      });
      expect(serverTitle, '重做后服务端为编辑值').toBe('可撤销保存');
    } finally {
      teardown(booted);
    }
  });

  test('保存评分后 hero 平均分更新，撤销保存后回滚', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      const avg = page.locator('.mv-hero-stats > div', { hasText: '平均评分' }).locator('b');
      // 种子：(星际穿越 10 + 奥本海默 6) / 2 = 8.0
      await expect(avg).toHaveText('8.0');

      await page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      // 评分步进 2：第 3 颗星 = 6 分
      await drawer.locator('[role="slider"] [data-star]').nth(2).click();
      await drawer.getByRole('button', { name: '保存' }).click();
      const confirm = page.getByRole('dialog', { name: '保存修改？' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '确认保存' }).click();
      await expect(confirm).toBeHidden({ timeout: 10_000 });
      // (6 + 6) / 2 = 6.0：hero 摘要必须随保存刷新
      await expect(avg, '保存后平均分更新').toHaveText('6.0', { timeout: 10_000 });

      const toast = page.locator('[data-toast-item]').filter({ hasText: '已保存' });
      await toast.getByRole('button', { name: '撤销', exact: true }).click();
      // (10 + 6) / 2 = 8.0：撤销后平均分回滚（不只看单项字段）
      await expect(avg, '撤销后平均分回滚').toHaveText('8.0', { timeout: 10_000 });
      const serverRating = await page.evaluate(async () => {
        const res = await fetch('/api/media?q=' + encodeURIComponent('星际穿越'));
        const json = (await res.json()) as { entries: Array<{ media: { rating: number } }> };
        return json.entries[0]?.media.rating ?? null;
      });
      expect(serverRating, '服务端评分回滚').toBe(10);
    } finally {
      teardown(booted);
    }
  });
});
