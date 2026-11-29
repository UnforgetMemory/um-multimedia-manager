import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 异步反馈与 toast 生命周期（从 web-confirmations.spec.ts 拆出，保持单文件 ≤600 行）：
 * 请求在途的确认框 loading、浮层期间暂停/积压恢复、模态焦点与 toast 行动按钮、进度条提前关闭。
 */

test.describe('异步反馈与 toast 生命周期', () => {
  test('删除请求期间确认框保持打开并显示 loading，完成后关闭', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      // 延迟 DELETE，制造可观测的「请求在途」窗口
      // 用**测试控制的闸门**制造在途窗口（固定 700ms 在高负载下会提前落地，导致
      // 「加载中点击遮罩不关闭」的前提失效——X141 实测 element not found）。
      let releaseDelete: (() => void) | undefined;
      const deleteGate = new Promise<void>((resolve) => {
        releaseDelete = resolve;
      });
      await page.route('**/api/marks/**', async (route) => {
        if (route.request().method() === 'DELETE') {
          await deleteGate;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      const markRow = manage.locator('.mv-row', { hasText: '诺兰导演' });
      await markRow.getByRole('button', { name: '删除' }).click();
      const confirm = page.getByRole('dialog', { name: '删除标注「诺兰导演」？' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '删除', exact: true }).click();

      // 请求在途：确认框不关闭、确认键进入 loading（aria-busy）
      await expect(confirm, '请求在途确认框保持打开').toBeVisible();
      // loading 期间按钮文本被 spinner 替换（可访问名消失）→ 按 DOM 顺序取确认键（取消在前）
      await expect(confirm.locator('button').last(), '确认键 loading（aria-busy）').toHaveAttribute(
        'aria-busy',
        'true',
      );
      await expect(confirm.getByRole('status'), '删除请求期间 忙碌播报').toHaveText(
        '正在删除标注…',
      );

      // 在途关闭闸门：Esc 与遮罩点击都不得提前关框（防重复提交）
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      await expect(confirm, 'loading 期间 Esc 不关闭').toBeVisible();
      await page.mouse.click(10, 10);
      await page.waitForTimeout(250);
      await expect(confirm, 'loading 期间 遮罩点击不关闭').toBeVisible();

      // 放行闸门：请求此刻才落地，确认框随之关闭
      releaseDelete!();
      // 完成后：确认框关闭、行消失、成功 toast
      await expect(confirm).toBeHidden({ timeout: 10_000 });
      await expect(markRow).toHaveCount(0, { timeout: 10_000 });
      await expect(page.getByText(/已删除标注/).first(), '删除成功 toast').toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('保存请求期间确认框保持打开并显示 loading，完成后关闭', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await page.locator('#mv-title').fill('慢保存');

      // 延迟 PATCH，制造可观测的「请求在途」窗口
      // 测试控制的闸门（不要用固定延迟：高负载下会提前落地使「加载中」断言失效）
      let releaseSave: (() => void) | undefined;
      const saveGate = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      await page.route('**/api/media/*', async (route) => {
        if (route.request().method() === 'PATCH') {
          await saveGate;
        }
        await route.continue();
      });

      await drawer.getByRole('button', { name: '保存' }).click();
      const confirm = page.getByRole('dialog', { name: '保存修改？' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '确认保存' }).click();

      // 请求在途：确认框不关闭、确认键 loading（aria-busy）
      await expect(confirm, '请求在途确认框保持打开').toBeVisible();
      await expect(confirm.locator('button').last(), '确认键 loading（aria-busy）').toHaveAttribute(
        'aria-busy',
        'true',
      );
      await expect(confirm.getByRole('status'), '保存请求期间 忙碌播报').toHaveText(
        '正在保存修改…',
      );

      // 在途关闭闸门：Esc 与遮罩点击都不得提前关框（防重复提交）
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      await expect(confirm, 'loading 期间 Esc 不关闭').toBeVisible();
      await page.mouse.click(10, 10);
      await page.waitForTimeout(250);
      await expect(confirm, 'loading 期间 遮罩点击不关闭').toBeVisible();

      // 放行闸门：请求此刻才落地
      releaseSave!();
      await expect(confirm).toBeHidden({ timeout: 10_000 });
      await expect(drawer.locator('h2')).toHaveText('慢保存', { timeout: 10_000 });
      await expect(page.getByText(/已保存/).first(), '保存成功 toast').toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('创建请求期间「取消」禁用、对话框保持，完成后关闭并入墙', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      // 延迟 POST，制造可观测的「提交在途」窗口
      // 测试控制的闸门（同上）
      let releaseCreate: (() => void) | undefined;
      const createGate = new Promise<void>((resolve) => {
        releaseCreate = resolve;
      });
      await page.route('**/api/media', async (route) => {
        if (route.request().method() === 'POST') {
          await createGate;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      await page.locator('#mv-create-title').fill('慢创建');
      await page.locator('#mv-create-provider').fill('999');
      await dialog.getByRole('button', { name: '创建', exact: true }).click();

      // 提交在途：对话框保持、「取消」可见禁用（不再静默拒绝关闭）
      await expect(dialog, '提交在途对话框保持').toBeVisible();
      await expect(
        dialog.getByRole('button', { name: '取消', exact: true }),
        '提交在途取消禁用',
      ).toBeDisabled();

      // 在途关闭闸门：Esc / 遮罩点击都不得关框，也不得弹出「放弃编辑」确认框
      const discardConfirm = page.getByRole('dialog', { name: '放弃未保存的修改？' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
      await expect(dialog, '提交在途 Esc 不关闭').toBeVisible();
      await expect(discardConfirm, '提交在途 Esc 不弹弃改确认').toHaveCount(0);
      await page.mouse.click(10, 10);
      await page.waitForTimeout(250);
      await expect(dialog, '提交在途遮罩点击不关闭').toBeVisible();
      await expect(discardConfirm, '提交在途遮罩不弹弃改确认').toHaveCount(0);

      // 放行闸门：请求此刻才落地
      releaseCreate!();
      await expect(dialog).toBeHidden({ timeout: 10_000 });
      await expect(
        page.locator('.mv-wall .mv-card', { hasText: '慢创建' }),
        '创建完成后入墙',
      ).toHaveCount(1, { timeout: 10_000 });
      await expect(page.getByText(/已添加/).first(), '创建成功 toast').toBeVisible({
        timeout: 5_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('浮层打开期间 toast 不自动消失，关闭浮层后恢复倒计时', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      await manage
        .locator('.mv-row', { hasText: '诺兰导演' })
        .getByRole('button', { name: '删除' })
        .click();
      const confirm = page.getByRole('dialog', { name: '删除标注「诺兰导演」？' });
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect(confirm).toBeHidden({ timeout: 10_000 });

      // 管理框仍打开（overlay depth>0）：默认 3s 的提示不应自动消失
      const toast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
      await expect(toast, '删除成功 toast').toBeVisible({ timeout: 5_000 });
      // 带撤销行动按钮的 toast 默认 6s：等待必须 >6s 才能证明「暂停」而非「还没到期」
      await page.waitForTimeout(6_800);
      await expect(toast, '浮层打开期间 toast 保持').toBeVisible();

      // 关闭浮层后恢复倒计时 → 提示在数秒内消失
      await manage.getByRole('button', { name: '关闭' }).click();
      await expect(manage).toBeHidden();
      await expect(toast, '关闭浮层后恢复自动关闭').toBeHidden({ timeout: 8_000 });
    } finally {
      teardown(booted);
    }
  });

  test('浮层关闭后多条积压 toast 恢复倒计时并全部清空', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      // 直接用 API 造第二个标注（不占用 UI 流程），随后两条都经 UI 删除
      await page.evaluate(async () => {
        const res = await fetch('/api/marks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: '待删B', color: '#0f766e' }),
        });
        if (!res.ok) throw new Error('seed second mark failed');
      });

      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      for (const name of ['诺兰导演', '待删B']) {
        await manage
          .locator('.mv-row', { hasText: name })
          .getByRole('button', { name: '删除' })
          .click();
        const confirm = page.getByRole('dialog', { name: `删除标注「${name}」？` });
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: '删除', exact: true }).click();
        await expect(confirm, `${name} 删除完成`).toBeHidden({ timeout: 10_000 });
        await expect(manage.locator('.mv-row', { hasText: name })).toHaveCount(0, {
          timeout: 10_000,
        });
      }

      // 管理框仍打开：两条成功 toast 都处于暂停态，不应已过期
      const toasts = page.locator('[data-toast-item]');
      await expect(toasts, '积压两条 toast').toHaveCount(2, { timeout: 5_000 });
      // 两条都是带撤销的 6s toast：等 6.8s 仍保持才算暂停生效
      await page.waitForTimeout(6_800);
      await expect(toasts, '浮层期间两条都保持').toHaveCount(2);

      // 关闭浮层 → 恢复倒计时 → 全部清空（无卡死/无重复残留）
      await manage.getByRole('button', { name: '关闭' }).click();
      await expect(manage).toBeHidden();
      await expect(toasts, '关闭浮层后积压全部清空').toHaveCount(0, { timeout: 8_000 });
    } finally {
      teardown(booted);
    }
  });

  test('模态打开期间 toast 行动按钮不可键盘到达；关闭后可达并可用', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      await manage
        .locator('.mv-row', { hasText: '诺兰导演' })
        .getByRole('button', { name: '删除' })
        .click();
      const confirm = page.getByRole('dialog', { name: '删除标注「诺兰导演」？' });
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect(confirm).toBeHidden({ timeout: 10_000 });
      const toast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
      await expect(toast, '删除成功 toast').toBeVisible({ timeout: 5_000 });
      const undo = toast.getByRole('button', { name: '撤销', exact: true });

      // 删除确认框关闭后：原焦点（行按钮）已随数据刷新移除 → 焦点必须回落到下层管理框
      // （不得掉到 body；见 use-overlay deactivate 回退逻辑）
      await expect
        .poll(async () => manage.evaluate((el) => el.contains(document.activeElement)), {
          message: '确认框关闭后焦点回落到管理框',
          timeout: 5_000,
        })
        .toBe(true);

      // 模态期间：toast「撤销」在 DOM 内但绝不进入键盘焦点（模态语义优先）
      for (let index = 0; index < 12; index += 1) {
        await page.keyboard.press('Tab');
        const undoFocused = await undo.evaluate((el) => el === document.activeElement);
        expect(undoFocused, `第 ${index + 1} 次 Tab 不得落在 toast 撤销上`).toBe(false);
      }

      // 关闭模态后：恢复计时 + 焦点归还；Tab 可到达 toast 行动按钮并用 Enter 触发
      await page.keyboard.press('Escape');
      await expect(manage).toBeHidden();
      let reached = false;
      for (let index = 0; index < 120; index += 1) {
        await page.keyboard.press('Tab');
        const isUndo = await undo.evaluate((el) => el === document.activeElement);
        if (isUndo) {
          reached = true;
          break;
        }
      }
      expect(reached, '关闭模态后 Tab 可到达「撤销」').toBe(true);
      await page.keyboard.press('Enter');
      await expect(page.getByText(/已恢复标注/).first(), '键盘撤销生效').toBeVisible({
        timeout: 10_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('进度 toast 在完成前被关闭：后台任务继续、成功反馈与关联回补不丢', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      // 批量场景：1 个标注挂 6 个条目（>4 触发分批 + 进度 toast）
      await page.evaluate(async () => {
        const req = async (url: string, method: string, body: unknown) => {
          const response = await fetch(url, {
            method,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!response.ok) throw new Error(`seed ${url} → ${response.status}`);
          return (await response.json()) as Record<string, unknown>;
        };
        const mark = await req('/api/marks', 'POST', { name: '批量标注', color: '#0f766e' });
        const markId = (mark.mark as { id: string }).id;
        for (let index = 1; index <= 6; index += 1) {
          const media = await req('/api/media', 'POST', {
            kind: 'movie',
            title: `批量条目 ${index}`,
            year: 2020,
            status: 2,
            rating: 8,
          });
          const mediaId = (media.media as { id: string }).id;
          await req(`/api/media/${mediaId}/marks`, 'PUT', { markIds: [markId] });
        }
      });
      await page.reload({ waitUntil: 'networkidle' });

      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      await manage
        .locator('.mv-row', { hasText: '批量标注' })
        .getByRole('button', { name: '删除' })
        .click();
      const confirm = page.getByRole('dialog', { name: '删除标注「批量标注」？' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect(confirm).toBeHidden({ timeout: 10_000 });
      const toast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
      await expect(toast).toBeVisible({ timeout: 5_000 });

      // 延迟逐媒体回写，确保撤销还在进行时进度条可被观察到
      await page.route('**/api/media/*/marks', async (route) => {
        if (route.request().method() === 'PUT') {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        await route.continue();
      });
      await toast.getByRole('button', { name: '撤销', exact: true }).click();
      const progress = page.locator('[data-toast-item]').filter({ hasText: '正在恢复标注关联' });
      await expect(progress, '分批撤销进度 toast').toBeVisible({ timeout: 10_000 });

      // 用户主动关闭进度条 → 后台任务不得中断；完成反馈照常出现
      await progress.locator('button').last().click();
      await expect(progress, '进度条已关闭').toHaveCount(0);
      await expect(page.getByText(/已恢复标注/).first(), '成功反馈不丢').toBeVisible({
        timeout: 20_000,
      });
      const usage = await page.evaluate(async () => {
        const response = await fetch('/api/marks');
        const json = (await response.json()) as {
          marks: Array<{ name: string; usageCount: number }>;
        };
        return json.marks.find((mark) => mark.name === '批量标注')?.usageCount ?? 0;
      });
      expect(usage, '6 个条目关联已回补').toBeGreaterThanOrEqual(6);
    } finally {
      teardown(booted);
    }
  });

  test('进度条关闭后撤销仍失败：错误 toast 重试成功且不重复建定义', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.evaluate(async () => {
        const req = async (url: string, method: string, body: unknown) => {
          const response = await fetch(url, {
            method,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!response.ok) throw new Error(`seed ${url} → ${response.status}`);
          return (await response.json()) as Record<string, unknown>;
        };
        const mark = await req('/api/marks', 'POST', { name: '批量标注', color: '#0f766e' });
        const markId = (mark.mark as { id: string }).id;
        for (let index = 1; index <= 6; index += 1) {
          const media = await req('/api/media', 'POST', {
            kind: 'movie',
            title: `批量条目 ${index}`,
            year: 2020,
            status: 2,
            rating: 8,
          });
          const mediaId = (media.media as { id: string }).id;
          await req(`/api/media/${mediaId}/marks`, 'PUT', { markIds: [markId] });
        }
      });
      await page.reload({ waitUntil: 'networkidle' });

      await page.getByRole('button', { name: '管理标注' }).click();
      const manage = page.getByRole('dialog', { name: '管理标注' });
      await expect(manage).toBeVisible();
      await manage
        .locator('.mv-row', { hasText: '批量标注' })
        .getByRole('button', { name: '删除' })
        .click();
      const confirm = page.getByRole('dialog', { name: '删除标注「批量标注」？' });
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect(confirm).toBeHidden({ timeout: 10_000 });
      const deleteToast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
      await expect(deleteToast).toBeVisible({ timeout: 5_000 });

      // 第一次 PUT：延迟后 abort → 进度窗口内关闭进度条，随后撤销失败
      let aborted = false;
      await page.route('**/api/media/*/marks', async (route) => {
        if (route.request().method() === 'PUT' && !aborted) {
          aborted = true;
          await new Promise((resolve) => setTimeout(resolve, 300));
          await route.abort();
          return;
        }
        await route.continue();
      });
      await deleteToast.getByRole('button', { name: '撤销', exact: true }).click();
      const progress = page.locator('[data-toast-item]').filter({ hasText: '正在恢复标注关联' });
      await expect(progress, '进度条').toBeVisible({ timeout: 10_000 });
      await progress.locator('button').last().click();
      await expect(progress).toHaveCount(0);

      const retryToast = page
        .locator('[data-toast-item]')
        .filter({ has: page.getByRole('button', { name: '重试', exact: true }) });
      await expect(retryToast, '失败 toast 带重试').toBeVisible({ timeout: 20_000 });
      await page.unroute('**/api/media/*/marks');

      // 防重入：同一帧双击「重试」只允许执行一次（PUT 次数 = 6，而不是 12）
      let retryPutCount = 0;
      await page.route('**/api/media/*/marks', async (route) => {
        if (route.request().method() === 'PUT') retryPutCount += 1;
        await route.continue();
      });
      await page.evaluate(() => {
        const button = document.querySelector('[data-toast-item] [data-toast-action]');
        button?.click();
        button?.click();
      });
      await expect
        .poll(
          async () =>
            page.evaluate(async () => {
              const response = await fetch('/api/marks');
              const json = (await response.json()) as {
                marks: Array<{ name: string; usageCount: number }>;
              };
              return json.marks.find((mark) => mark.name === '批量标注')?.usageCount ?? 0;
            }),
          { message: '重试后关联回补', timeout: 20_000 },
        )
        .toBeGreaterThanOrEqual(6);
      await page.unroute('**/api/media/*/marks');
      expect(retryPutCount, '同帧双击重试只执行一次（6 部媒体 → 6 次 PUT）').toBe(6);
      const noDup = await page.evaluate(async () => {
        const response = await fetch('/api/marks');
        const json = (await response.json()) as { marks: Array<{ name: string }> };
        return json.marks.filter((mark) => mark.name === '批量标注').length;
      });
      expect(noDup, '重试不重复建同名标注').toBe(1);
    } finally {
      teardown(booted);
    }
  });
});
