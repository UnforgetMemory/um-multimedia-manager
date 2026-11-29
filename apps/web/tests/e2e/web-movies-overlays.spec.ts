import { test, expect } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 真实嵌套浮层的 Esc 分层（从 web-movies.spec 抽出：尺寸门禁 ≤600 行）。
 * 脏抽屉 → 弃改确认框：第一层 Esc 只关确认框（抽屉编辑态保持）、再 Esc 重开确认、
 * 「放弃修改」才真正关闭抽屉 —— 验证浮层栈在真实业务编排里成立。
 */
test('Esc 分层：弃改确认框只关自身，抽屉编辑态保持；再 Esc 重开确认并放弃关闭', async ({
  page,
}) => {
  const booted = await boot('movies');
  try {
    await page.goto(booted.base, { waitUntil: 'networkidle' });
    await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
    await page.locator('.mv-wall .mv-card', { hasText: '星际穿越' }).click();
    const drawer = page.locator('.mv-drawer');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: '编辑' }).click();
    // 制造脏状态：改状态
    await drawer.getByRole('button', { name: '在看' }).click();
    await drawer.getByRole('button', { name: '取消' }).click();

    const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
    await expect(discard).toBeVisible();
    await expect(
      discard.getByRole('button', { name: '继续编辑' }),
      '初始焦点在安全侧「继续编辑」',
    ).toBeFocused();
    // 第一层 Esc：只关确认框，抽屉仍打开且仍在编辑态
    await page.keyboard.press('Escape');
    await expect(discard).toBeHidden();
    await expect(drawer, '抽屉保持打开').toBeVisible();
    await expect(drawer.getByRole('button', { name: '保存' }), '仍在编辑态').toBeVisible();

    // 第二层 Esc：脏状态再次弹出确认框（不是直接关抽屉）
    await page.keyboard.press('Escape');
    await expect(discard, '脏抽屉再按 Esc 重开确认').toBeVisible();
    // 危险动作的完整键盘路径：安全侧默认焦点 → Tab 到危险键 → Enter 才执行
    await expect(discard.getByRole('button', { name: '继续编辑' }), '安全侧默认焦点').toBeFocused();
    await page.keyboard.press('Tab');
    const discardButton = discard.getByRole('button', { name: '放弃修改' });
    await expect(discardButton, 'Tab 后到危险键').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(discard).toBeHidden();
    await expect(drawer, '放弃后抽屉关闭').toBeHidden();
  } finally {
    teardown(booted);
  }
});
