import { test, expect } from '@playwright/test';
import { boot, confirmSave, setLocale, teardown } from './ui-probe-helpers';

/**
 * 表单必填校验（此前是**静默无反应**：必填字段为空点「创建」，对话框不动、无错误、无 aria-invalid，
 * 键盘用户完全不知道发生了什么）。现在契约：
 *  - 点提交 → 每个空必填字段标记 `aria-invalid` + `UiField` 错误文案，焦点送到第一个无效字段；
 *  - 填好一个字段 → 该字段错误即时消失（其余保持）；
 *  - 全部填好 → 正常提交（对话框关闭、入墙）。
 */
test.describe('表单必填校验', () => {
  test('创建条目：空提交给出字段级错误与焦点，逐个字段修复后提交成功', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();

      // 说明文案必须与实际校验一致（真实回归：曾写「只填标题也能建」，但平台 ID 是必填）
      await expect(dialog).toContainText('平台 ID 必填');
      await expect(dialog).not.toContainText('只填标题');

      // 空提交：两个必填字段都报错 + 焦点落在第一个无效字段
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      const title = page.locator('#mv-create-title');
      const provider = page.locator('#mv-create-provider');
      await expect(title, '标题必填被标记').toHaveAttribute('aria-invalid', 'true');
      await expect(title, '标题声明必填语义').toHaveAttribute('aria-required', 'true');
      await expect(provider, '平台 ID 声明必填语义').toHaveAttribute('aria-required', 'true');
      await expect(provider, '平台 ID 必填被标记').toHaveAttribute('aria-invalid', 'true');
      await expect(dialog.getByText('请填写标题')).toBeVisible();
      await expect(dialog.getByText('请填写平台条目 ID')).toBeVisible();
      await expect(title, '焦点落到第一个无效字段').toBeFocused();
      await expect(dialog, '校验失败不关闭对话框').toBeVisible();

      // 填标题 → 该字段错误消失，provider 仍无效
      await title.fill('校验测试条目');
      await expect(title).not.toHaveAttribute('aria-invalid', 'true');
      await expect(provider).toHaveAttribute('aria-invalid', 'true');
      await expect(dialog.getByText('请填写标题')).toHaveCount(0);

      // 填 provider → 提交成功
      await provider.fill('900001');
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      await expect(page.locator('.mv-wall .mv-card'), '创建成功入墙').toHaveCount(3, {
        timeout: 15_000,
      });
    } finally {
      teardown(booted);
    }
  });

  test('电影编辑：年份/时长非法值给字段级错误且不提交，修复后可保存', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '编辑' }).click();
      await expect(page.locator('#mv-title')).toBeVisible();

      // 历史缺陷：type=number 让 v-model 变 number，numOrNull 里 .trim() 抛错 → 保存静默失败；
      // 且越界值/小数会被静默四舍五入或吞成 null。现在必须字段级报错且不提交。
      await page.locator('#mv-year').fill('1500');
      await page.locator('#mv-runtime').fill('20000');
      await drawer.getByRole('button', { name: '保存' }).click();

      const year = page.locator('#mv-year');
      const runtime = page.locator('#mv-runtime');
      await expect(year, '年份越界被标记').toHaveAttribute('aria-invalid', 'true');
      await expect(runtime, '时长越界被标记').toHaveAttribute('aria-invalid', 'true');
      await expect(drawer.getByText('年份需为 1800–2200 之间的整数')).toBeVisible();
      await expect(drawer.getByText('时长需为 0–10000 之间的整数')).toBeVisible();
      await expect(year, '焦点落到第一个无效字段').toBeFocused();
      await expect(page.locator('#mv-title'), '校验失败不退出编辑态').toBeVisible();

      // 修复后保存成功（视图模式显示新值）
      await year.fill('1999');
      await runtime.fill('142');
      await drawer.getByRole('button', { name: '保存' }).click();
      await confirmSave(page);
      await expect(page.locator('#mv-title')).toHaveCount(0, { timeout: 15_000 });
      await expect(drawer.getByText('1999')).toBeVisible();
    } finally {
      teardown(booted);
    }
  });

  test('标注名称为空：改名/新建都给内联错误并可修正', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      // 改名：空名保存 → 对话框内错误 + 保持编辑态 + 焦点回输入框
      await page.getByRole('button', { name: '管理标注' }).click();
      const dialog = page.getByRole('dialog', { name: '管理标注' });
      await dialog.getByRole('button', { name: '重命名' }).first().click();
      const renameInput = dialog.locator('input[type="text"]').first();
      await expect(renameInput).toBeFocused();
      await renameInput.fill('');
      await dialog.getByRole('button', { name: '保存' }).click();
      const label = dialog.getByText('标注名不能为空');
      await expect(label, '空名给内联错误').toBeVisible();
      await expect(renameInput, '空名输入框被标记').toHaveAttribute('aria-invalid', 'true');
      await expect(renameInput, '保持编辑态').toBeVisible();
      await expect(renameInput, '焦点回到输入框').toBeFocused();
      await renameInput.fill('校验过的标注名');
      await expect(renameInput).not.toHaveAttribute('aria-invalid', 'true');
      await dialog.getByRole('button', { name: '保存' }).click();
      await expect(dialog.locator('input[type="text"]')).toHaveCount(0, { timeout: 15_000 });
      await expect(dialog.getByText('校验过的标注名')).toBeVisible();
      await page.keyboard.press('Escape');

      // 新建标注：空名回车 → 抽屉内错误；填名后回车成功打标
      await page.locator('.mv-wall .mv-card').first().click();
      const drawer = page.locator('.mv-drawer');
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: '＋ 新建标注' }).click();
      const markInput = drawer.locator('input[placeholder*="标注名"]').first();
      await markInput.press('Enter');
      await expect(drawer.getByText('标注名不能为空'), '新建标注空名给错误').toBeVisible();
      await expect(markInput, '新建标注输入框被标记').toHaveAttribute('aria-invalid', 'true');
      await markInput.fill('空名校验后的标注');
      await expect(markInput).not.toHaveAttribute('aria-invalid', 'true');
      await markInput.press('Enter');
      await expect(
        drawer.getByRole('button', { name: '空名校验后的标注', pressed: true }),
        '填名后打标成功',
      ).toBeVisible({ timeout: 15_000 });
    } finally {
      teardown(booted);
    }
  });
});

/**
 * 可访问性树（CDP Accessibility.getFullAXTree）语义断言：
 * DOM 属性齐全 ≠ 读屏能拿到 —— 这里直接读 Chromium 暴露给辅助技术的 role/name/properties，
 * 钉住「必填/无效/错误描述/焦点」这些屏幕阅读器真正消费的信息。
 */
async function axNodes(page: import('@playwright/test').Page) {
  const client = await page.context().newCDPSession(page);
  const { nodes } = (await client.send('Accessibility.getFullAXTree')) as {
    nodes: Array<{
      role?: { value?: string };
      name?: { value?: string };
      description?: { value?: string };
      properties?: Array<{ name: string; value?: { value?: unknown } }>;
    }>;
  };
  await client.detach();
  return nodes.map((node) => {
    const properties = Object.fromEntries(
      (node.properties ?? []).map((prop) => [prop.name, prop.value?.value]),
    );
    return {
      role: node.role?.value ?? '',
      name: node.name?.value ?? '',
      description: node.description?.value ?? '',
      required: properties.required,
      invalid: properties.invalid,
      focused: properties.focused,
    };
  });
}

test.describe('可访问性树语义', () => {
  test('创建对话框：必填/无效/错误描述/焦点在 AX 树中都成立', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog', { name: '添加条目' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '创建', exact: true }).click();
      await expect(dialog.getByText('请填写标题')).toBeVisible();

      const nodes = await axNodes(page);
      const dialogNode = nodes.find((node) => node.role === 'dialog' && node.name === '添加条目');
      expect(dialogNode, '对话框在 AX 树中带名称').toBeTruthy();
      expect(dialogNode?.description, '对话框描述（副标题）被读屏获得').not.toBe('');

      const titleNode = nodes.find((node) => node.role === 'textbox' && node.name === '标题');
      expect(titleNode, '标题 textbox 存在').toBeTruthy();
      expect(titleNode?.required, '标题 required=true').toBe(true);
      expect(titleNode?.invalid, '标题 invalid=true').toBe('true');
      expect(titleNode?.description, '标题关联错误描述').toBe('请填写标题');
      expect(titleNode?.focused, '焦点在标题（首个无效字段）').toBe(true);

      const providerNode = nodes.find((node) => node.role === 'textbox' && node.name === '平台 ID');
      expect(providerNode?.required, '平台 ID required=true').toBe(true);
      expect(providerNode?.invalid, '平台 ID invalid=true').toBe('true');
      expect(providerNode?.description, '平台 ID 关联错误描述').toBe('请填写平台条目 ID');

      expect(
        nodes.filter((node) => node.role === 'alert').length,
        '两个字段错误各有一条 alert 播报',
      ).toBeGreaterThanOrEqual(2);

      // 填好标题：invalid 撤销，错误描述消失，required 仍在
      await page.locator('#mv-create-title').fill('可访问性树测试');
      await page.waitForTimeout(200);
      const after = await axNodes(page);
      const titleAfter = after.find((node) => node.role === 'textbox' && node.name === '标题');
      expect(titleAfter?.invalid, '填好后 invalid 撤销').toBe('false');
      expect(titleAfter?.required, '填好后 required 仍在').toBe(true);
      expect(titleAfter?.description, '填好后错误描述消失').toBe('');
    } finally {
      teardown(booted);
    }
  });
});

/**
 * 英文界面的校验语义：错误文案必须来自 en 词典（不得含 CJK），且 aria 关联/必填语义
 * 在切语言后依然成立（i18n × a11y 的组合此前只在中文验证）。
 */
test.describe('英文界面表单校验', () => {
  test('空提交：英文错误文案 + aria-describedby 关联 + 无 CJK', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await setLocale(page, 'en');
      await page.getByRole('button', { name: 'Add entry' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add entry' });
      await expect(dialog).toBeVisible();

      await dialog.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(dialog.getByText('Title is required')).toBeVisible();
      await expect(dialog.getByText('Provider ID is required')).toBeVisible();

      const title = page.locator('#mv-create-title');
      await expect(title).toHaveAttribute('aria-invalid', 'true');
      await expect(title).toHaveAttribute('aria-required', 'true');
      const describedBy = await title.getAttribute('aria-describedby');
      expect(describedBy, '错误文案通过 aria-describedby 关联').toBeTruthy();
      await expect(page.locator(`#${describedBy}`)).toHaveText('Title is required');

      // 英文界面不得出现中文错误文案
      const dialogText = await dialog.innerText();
      expect(dialogText, '英文界面无 CJK 错误文案').not.toMatch(/[\u4e00-\u9fff]/);
    } finally {
      teardown(booted);
    }
  });
});
