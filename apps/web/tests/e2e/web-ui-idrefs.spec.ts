import { test, expect, type Page } from '@playwright/test';
import { boot, teardown } from './ui-probe-helpers';

/**
 * DOM id 唯一性 + IDREF 可解析性（跨 5 个界面状态）。
 *
 * 这类缺陷在 axe 里只报一部分（label 关联错了会报 critical，但 aria-controls 指向不存在
 * 元素通常静默）；手工审查也看不出来。规则：
 *  1. 任一时刻页面上 `id` 必须唯一（重复 id 会让 label/aria 关联指向"先出现的那个"）；
 *  2. 所有 `aria-labelledby` / `aria-describedby` / `aria-controls` / `aria-owns` / `<label for>`
 *     的引用目标必须真实存在（多 IDREFIX 用空格分隔，逐个校验）。
 */
const REF_ATTRIBUTES = ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'for'];

async function collectIdRefProblems(page: Page) {
  return page.evaluate((attributes) => {
    const ids = new Map<string, number>();
    for (const el of document.querySelectorAll('[id]')) {
      const id = el.id;
      if (!id) continue;
      ids.set(id, (ids.get(id) ?? 0) + 1);
    }
    const duplicates = [...ids.entries()]
      .filter(([, count]) => count > 1)
      .map(([id, count]) => `${id}×${count}`);

    const missing: string[] = [];
    for (const element of document.querySelectorAll(
      '[aria-labelledby],[aria-describedby],[aria-controls],[aria-owns],label[for]',
    )) {
      for (const attribute of attributes) {
        const value = element.getAttribute(attribute);
        if (!value) continue;
        for (const token of value.trim().split(/\s+/)) {
          if (token && !document.getElementById(token)) {
            missing.push(`${element.tagName.toLowerCase()}[${attribute}="${token}"]`);
          }
        }
      }
    }
    return { duplicates, missing };
  }, REF_ATTRIBUTES);
}

async function expectValidIdRefs(page: Page, label: string) {
  const problems = await collectIdRefProblems(page);
  expect(problems.duplicates, `${label}：DOM id 必须唯一`).toEqual([]);
  expect(problems.missing, `${label}：所有 aria/label 引用必须可解析`).toEqual([]);
}

test.describe('DOM id 与 IDREF 完整性', () => {
  test('电影墙 / 创建 / 详情抽屉 / 标注管理 / 记录镜像 五个状态', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await expectValidIdRefs(page, '电影墙');

      // 创建对话框
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const createDialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(createDialog).toBeVisible();
      await expectValidIdRefs(page, '创建对话框');
      await page.keyboard.press('Escape');
      await expect(createDialog).toBeHidden();

      // 详情抽屉（编辑态字段更多，label for 全在这里）
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await expectValidIdRefs(page, '详情抽屉');
      await drawer.getByRole('button', { name: '编辑' }).click();
      await expect(page.locator('#mv-title')).toBeVisible();
      await expectValidIdRefs(page, '详情编辑态');
      await drawer.getByRole('button', { name: '取消' }).click();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();

      // 标注管理（行内改名时 input 与列表并存）
      await page.getByRole('button', { name: '管理标注' }).click();
      const marksDialog = page.getByRole('dialog', { name: '管理标注' });
      await expect(marksDialog).toBeVisible();
      await expectValidIdRefs(page, '标注管理');
      await marksDialog.getByRole('button', { name: '重命名' }).first().click();
      await expect(marksDialog.locator('input[type="text"]').first()).toBeVisible();
      await expectValidIdRefs(page, '标注行内改名');
      await page.keyboard.press('Escape');
      await expect(marksDialog).toBeHidden();

      // 记录镜像
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr').first()).toBeVisible({
        timeout: 15_000,
      });
      await expectValidIdRefs(page, '记录镜像');
    } finally {
      teardown(booted);
    }
  });
});
