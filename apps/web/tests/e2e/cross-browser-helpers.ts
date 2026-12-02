import { expect, type Page } from '@playwright/test';

/**
 * 跨引擎冒烟的可复用脚本（从 web-ui-cross-browser.spec.ts 抽出：原文件超过 600 行尺寸门禁）。
 *
 * 只含 Page 级操作，不负责起停 server/浏览器；引擎循环留在 spec 里。
 */

export async function seed(base: string): Promise<void> {
  const post = async (url: string, body: unknown): Promise<void> => {
    const response = await fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`seed ${url} → ${response.status}`);
  };
  await post('/api/media', {
    kind: 'movie',
    title: '星际穿越',
    year: 2014,
    status: 2,
    rating: 10,
    links: [{ platform: 'tmdb', providerId: '157336', storeKey: 'movie::157336' }],
  });
  await post('/api/marks', { name: '诺兰导演', color: '#6d28d9' });
  await post('/api/media', {
    kind: 'movie',
    title: '奥本海默',
    year: 2023,
    status: 1,
    rating: 6,
    links: [{ platform: 'tmdb', providerId: '872585', storeKey: 'movie::872585' }],
  });
}

/** 批量撤销场景：一个标注挂 6 个条目（>UNDO_CHUNK=4，撤销会触发分批 + 进度 toast）。 */
export async function seedBulk(base: string): Promise<void> {
  const request = async (url: string, method: string, body: unknown) => {
    const response = await fetch(`${base}${url}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`seed ${method} ${url} → ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  };
  const mark = await request('/api/marks', 'POST', { name: '批量标注', color: '#0f766e' });
  const markId = (mark.mark as { id: string }).id;
  for (let index = 1; index <= 6; index += 1) {
    const media = await request('/api/media', 'POST', {
      kind: 'movie',
      title: `批量条目 ${index}`,
      year: 2020,
      status: 2,
      rating: 8,
    });
    const mediaId = (media.media as { id: string }).id;
    await request(`/api/media/${mediaId}/marks`, 'PUT', { markIds: [markId] });
  }
}

export async function smoke(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

  await page.goto(process.env.CROSS_BROWSER_BASE ?? '', { waitUntil: 'networkidle' });
  // 全量并发跑时 webkit 冷启动可能 >5s（实测出现过 0 卡片假红）；首帧预算放宽到 20s
  await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator('.mv-hero-stats b').first()).toHaveText('2');

  // 1) 海报 2:3 与卡片宽度（grid 在不同引擎下的取整差异容忍 2px）
  const poster = await page.evaluate(() => {
    const card = document.querySelector('.mv-wall .mv-card');
    const posterEl = card?.querySelector('.poster');
    if (!card || !posterEl) return null;
    const cardRect = card.getBoundingClientRect();
    const posterRect = posterEl.getBoundingClientRect();
    return { cardWidth: Math.round(cardRect.width), posterHeight: Math.round(posterRect.height) };
  });
  expect(poster).not.toBeNull();
  expect(
    Math.abs((poster?.posterHeight ?? 0) - (poster?.cardWidth ?? 0) * 1.5),
    '海报保持 2:3',
  ).toBeLessThanOrEqual(2);

  // 2) 标题两行截断（-webkit-line-clamp 在 FF/WK 的解析）
  expect(
    await page
      .locator('.mv-wall .mv-card .title')
      .first()
      .evaluate((el) => getComputedStyle(el).webkitLineClamp),
  ).toBe('2');

  // 3) 抽屉：打开 + 滚动锁 + Escape 关闭
  await page.locator('.mv-wall .mv-card').first().click();
  /*
   * 详情是 defineAsyncComponent 的懒 chunk（ADR-038）。WebKit 首次冷加载实测 3.6s，
   * 全量套件高负载下会超过默认 5s（不是功能回归：单独复跑 3 轮均能打开）。
   * 给冷 chunk 留 15s，仍以「是否打开」为硬断言。
   */
  await expect(page.locator('.mv-drawer')).toBeVisible({ timeout: 15_000 });
  const locked = await page.evaluate(() => ({
    overflow: document.body.style.overflow,
    inert: document.getElementById('app')?.hasAttribute('inert') ?? null,
  }));
  expect(locked.overflow, '抽屉打开时锁定页面滚动').toBe('hidden');
  expect(locked.inert, '抽屉打开时背景 inert').toBe(true);
  await page.keyboard.press('Escape');
  /*
   * 关闭断言与上面的打开断言同理：全量套件（chromium+firefox+webkit 三引擎）高负载下，
   * WebKit 的退场过渡 + 主线程调度实测会超过默认 5s（2026-12-01 全量跑红、单独复跑 1.3min 全绿）。
   * 放宽到 10s 只影响「等多久才判失败」，判据仍是必须消失；正常负载约 300ms 完成。
   */
  await expect(page.locator('.mv-drawer')).toBeHidden({ timeout: 10_000 });

  // 4) 对话框焦点陷阱：连续 Tab 不得逃出面板
  await page.getByRole('button', { name: '＋ 添加条目' }).click();
  const dialog = page.getByRole('dialog', { name: '添加条目' });
  // CreateMovieDialog 同为 defineAsyncComponent；WebKit 冷启动实测可超过默认 5s。
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  for (let i = 0; i < 14; i += 1) await page.keyboard.press('Tab');
  expect(
    await page.evaluate(() => {
      const active = document.activeElement;
      const panel = document.querySelector('[role="dialog"]');
      return active && panel ? panel.contains(active) : false;
    }),
    'Tab 焦点留在对话框内',
  ).toBe(true);
  await page.keyboard.press('Escape');

  // 4b) 校验错误态：字段错误、aria-invalid、焦点定位在 FF/WK 同样成立（数字输入行为各引擎有差异）
  await page.getByRole('button', { name: '＋ 添加条目' }).click();
  const createDialog = page.getByRole('dialog', { name: '添加条目' });
  await expect(createDialog).toBeVisible({ timeout: 15_000 });
  await createDialog.getByRole('button', { name: '创建', exact: true }).click();
  await expect(createDialog.getByText('请填写标题'), '空提交给字段错误').toBeVisible();
  await expect(page.locator('#mv-create-title'), '标题声明 aria-invalid').toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(page.locator('#mv-create-title'), '标题声明 aria-required').toHaveAttribute(
    'aria-required',
    'true',
  );
  expect(await page.evaluate(() => document.activeElement?.id), '焦点在第一个无效字段').toBe(
    'mv-create-title',
  );
  await page.keyboard.press('Escape');
  const discardCreate = page.getByRole('dialog', { name: '放弃填写的内容？' });
  if (await discardCreate.count()) {
    await discardCreate.getByRole('button', { name: '放弃填写' }).click();
  }
  await expect(createDialog).toBeHidden();

  // 4c) 抽屉数字字段校验（type=number 在 FF 的 v-model 行为）
  await page.locator('.mv-wall .mv-card').first().click();
  const drawer = page.locator('.mv-drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: '编辑' }).click();
  await page.locator('#mv-year').fill('1500');
  await drawer.getByRole('button', { name: '保存' }).click();
  await expect(
    drawer.getByText('年份需为 1800–2200 之间的整数'),
    '数字越界给字段错误',
  ).toBeVisible();
  await expect(page.locator('#mv-year'), '年份声明 aria-invalid').toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await drawer.getByRole('button', { name: '取消' }).click();
  const discardEdit = page.getByRole('dialog', { name: '放弃未保存的修改？' });
  if (await discardEdit.count()) {
    await discardEdit.getByRole('button', { name: '放弃修改' }).click();
  }
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // 5) 深色令牌：根主题切换必须改变页面底色（color-mix/令牌解析在不同引擎可用）
  const readBackground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const lightBg = await readBackground();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.classList.add('dark');
  });
  await page.waitForTimeout(300);
  const darkBg = await readBackground();
  expect(darkBg, '深色主题底色与亮色不同').not.toBe(lightBg);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.classList.remove('dark');
  });

  expect(errors, '无运行时错误').toEqual([]);
}

/**
 * 交互冒烟（跨引擎）：键盘空态出口 / 表单对话框初始焦点 / 危险确认框安全侧焦点。
 * 这些行为依赖 focus 时序与 inert/焦点陷阱，Chromium 绿不代表 WebKit 一致。
 */
export async function smokeInteractions(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

  await page.goto(process.env.CROSS_BROWSER_BASE ?? '', { waitUntil: 'networkidle' });
  await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2, { timeout: 20_000 });

  // 1) 搜索在筛选 Modal：输入后关闭，空态「清除筛选条件」可聚焦 + Enter 恢复列表
  await page.locator('[data-filter-trigger]').click();
  const filterDialog = page.locator('.mv-filter-dialog');
  await expect(filterDialog).toBeVisible({ timeout: 20_000 });
  await filterDialog.locator('input[type="search"]').fill('zzz-无匹配-跨引擎');
  await page.waitForTimeout(500); // debounce(250ms) 在 Modal 关闭前完成取数
  await page.keyboard.press('Escape');
  await expect(filterDialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText('没有匹配的条目')).toBeVisible({ timeout: 20_000 });
  const clear = page.getByRole('button', { name: '清除筛选条件' }).first();
  await clear.focus();
  await expect(clear, '空态清除按钮可聚焦').toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2, { timeout: 20_000 });

  // 2) 表单对话框  // 2) 表单对话框：打开即焦点首个字段
  await page.getByRole('button', { name: '＋ 添加条目' }).click();
  const createDialog = page.getByRole('dialog', { name: '添加条目' });
  await expect(createDialog).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#mv-create-kind'), '表单首字段聚焦').toBeFocused();
  await page.keyboard.press('Escape');
  await expect(createDialog).toBeHidden({ timeout: 20_000 });

  // 3) 危险确认框  // 3) 危险确认框：打开即聚焦安全侧「继续编辑」
  await page.locator('.mv-wall .mv-card').first().click();
  const drawer = page.locator('.mv-drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: '编辑' }).click();
  await page.locator('#mv-title').fill('跨引擎脏标题');
  await page.keyboard.press('Escape');
  const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
  await expect(discard).toBeVisible({ timeout: 20_000 });
  await expect(discard.getByRole('button', { name: '继续编辑' }), '安全侧焦点').toBeFocused();
  await page.keyboard.press('Escape');
  await expect(discard).toBeHidden({ timeout: 20_000 });
  await expect(drawer, '取消后抽屉仍在').toBeVisible();

  // 4) toast 行动按钮  // 4) toast 行动按钮（保存撤销）跨引擎可点：浮层打开时 toast 本体穿透、按钮仍可点
  const originalTitle = (await drawer.locator('h2').textContent())?.trim() ?? '';
  // 保存 PATCH 延迟，制造「请求在途」窗口：跨引擎验证 Esc 关闭闸门
  await page.route('**/api/media/*', async (route) => {
    if (route.request().method() === 'PATCH') {
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    await route.continue();
  });
  await drawer.getByRole('button', { name: '保存' }).click();
  const saveConfirm = page.getByRole('dialog', { name: '保存修改？' });
  await expect(saveConfirm).toBeVisible({ timeout: 20_000 });
  await saveConfirm.getByRole('button', { name: '确认保存' }).click();
  await expect(saveConfirm, '请求在途确认框保持打开').toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250); // 稳定窗口：防「关闭在下一拍才生效」的假绿
  await expect(saveConfirm, 'loading 期间 Esc 不关闭').toBeVisible();
  await expect(saveConfirm).toBeHidden({ timeout: 20_000 });
  await page.unroute('**/api/media/*');
  const savedToast = page.locator('[data-toast-item]').filter({ hasText: '已保存' });
  await expect(savedToast, '保存成功 toast').toBeVisible({ timeout: 20_000 });
  const undo = savedToast.getByRole('button', { name: '撤销', exact: true });
  await expect(undo, '撤销按钮可见').toBeVisible();
  await undo.click();
  await expect(page.getByText(/已撤销保存/).first(), '撤销反馈 toast').toBeVisible({
    timeout: 20_000,
  });
  await expect(drawer.locator('h2'), '撤销后标题回滚').toHaveText(originalTitle, {
    timeout: 20_000,
  });

  // 5) 模态期间 toast  // 5) 模态期间 toast「撤销」不进入键盘焦点；关闭模态后 Tab 可达并用 Enter 触发
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden({ timeout: 20_000 });
  await page.getByRole('button', { name: '管理标注' }).click();
  const manage = page.getByRole('dialog', { name: '管理标注' });
  await expect(manage).toBeVisible({ timeout: 20_000 });
  await manage
    .locator('.mv-row', { hasText: '诺兰导演' })
    .getByRole('button', { name: '删除' })
    .click();
  const delConfirm = page.getByRole('dialog', { name: '删除标注「诺兰导演」？' });
  await expect(delConfirm).toBeVisible({ timeout: 20_000 });
  await delConfirm.getByRole('button', { name: '删除', exact: true }).click();
  await expect(delConfirm).toBeHidden({ timeout: 20_000 });
  const delToast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
  await expect(delToast, '删除成功 toast').toBeVisible({ timeout: 20_000 });
  const delUndo = delToast.getByRole('button', { name: '撤销', exact: true });
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press('Tab');
    const undoFocused = await delUndo.evaluate((el) => el === document.activeElement);
    expect(undoFocused, `模态期间第 ${index + 1} 次 Tab 不得落在 toast 撤销上`).toBe(false);
  }
  await expect
    .poll(async () => manage.evaluate((el) => el.contains(document.activeElement)), {
      message: '确认框关闭后焦点回到管理框',
      timeout: 10_000,
    })
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(manage).toBeHidden({ timeout: 20_000 });
  let reachedUndo = false;
  for (let index = 0; index < 150; index += 1) {
    await page.keyboard.press('Tab');
    if (await delUndo.evaluate((el) => el === document.activeElement)) {
      reachedUndo = true;
      break;
    }
  }
  expect(reachedUndo, '关闭模态后 Tab 可到达 toast 撤销').toBe(true);
  await page.keyboard.press('Enter');
  const restoredToast = page.locator('[data-toast-item]').filter({ hasText: '已恢复标注' });
  await expect(restoredToast.first(), '键盘撤销生效').toBeVisible({ timeout: 20_000 });

  // 撤销 toast 的「重做」：再次删除重建的标注（行动链对称，跨引擎同口径）
  await expect(
    restoredToast.getByRole('button', { name: '重做', exact: true }),
    '恢复 toast 带重做',
  ).toBeVisible();
  await restoredToast.getByRole('button', { name: '重做', exact: true }).click();
  await expect(page.getByText(/已再次删除标注/).first(), '重做反馈 toast').toBeVisible({
    timeout: 20_000,
  });
  const redoUsage = await page.evaluate(async () => {
    const response = await fetch('/api/marks');
    const json = (await response.json()) as {
      marks: Array<{ name: string; usageCount: number }>;
    };
    return json.marks.find((mark) => mark.name === '诺兰导演')?.usageCount ?? 0;
  });
  expect(redoUsage, '重做后关联归零/标注消失').toBe(0);

  // 6a) 正常动效  // 6a) 正常动效：时长/曲线令牌在各引擎解析一致（数值契约，防引擎解析差异）
  const motionTokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      fast: style.getPropertyValue('--ui-dur-fast').trim(),
      base: style.getPropertyValue('--ui-dur-base').trim(),
      slow: style.getPropertyValue('--ui-dur-slow').trim(),
      easeStandard: style.getPropertyValue('--ui-ease-standard').trim(),
      easeEmphasized: style.getPropertyValue('--ui-ease-emphasized').trim(),
      easeExit: style.getPropertyValue('--ui-ease-exit').trim(),
    };
  });
  // 引擎差异：Firefox/WebKit 会把自定义属性时长规范化为秒（.12s），按数值比较而非字符串
  const toMs = (value: string): number => {
    const match = value.trim().match(/^(-?\d*\.?\d+)(ms|s)$/);
    if (!match) return Number.NaN;
    const amount = Number(match[1]);
    return match[2] === 'ms' ? amount : Math.round(amount * 1000);
  };
  expect(toMs(motionTokens.fast), '--ui-dur-fast(ms)').toBe(120);
  expect(toMs(motionTokens.base), '--ui-dur-base(ms)').toBe(180);
  expect(toMs(motionTokens.slow), '--ui-dur-slow(ms)').toBe(240);
  for (const [name, value] of [
    ['ease-standard', motionTokens.easeStandard],
    ['ease-emphasized', motionTokens.easeEmphasized],
    ['ease-exit', motionTokens.easeExit],
  ] as const) {
    expect(value, `--ui-${name}`).toContain('cubic-bezier');
  }

  // 抽屉入场动画使用慢档令牌（跨引擎把 var 解析成 0.24s）
  await page.locator('.mv-wall .mv-card').first().click();
  const normalDrawer = page.locator('.mv-drawer');
  await expect(normalDrawer).toBeVisible({ timeout: 20_000 });
  const drawerDurations = await page.evaluate(() => {
    const root = document.querySelector('.mv-drawer');
    if (!root) return null;
    const values: number[] = [];
    // 面板入场动画在抽屉内部元素上（transition 与 animation 都可能承载），遍历一层后代取样
    for (const el of [root, ...root.querySelectorAll('*')].slice(0, 160)) {
      const style = getComputedStyle(el);
      for (const value of [
        ...style.transitionDuration.split(','),
        ...style.animationDuration.split(','),
      ]) {
        const ms = Math.round(Number.parseFloat(value) * 1000);
        if (Number.isFinite(ms) && ms > 0) values.push(ms);
      }
    }
    return values;
  });
  expect(drawerDurations, '抽屉动效时长可读').not.toBeNull();
  // 跨引擎把 var(--ui-dur-*) 解析成具体时长；所有出现值必须来自令牌刻度 {fast,base,slow}
  const allowedDurations = new Set([120, 180, 240]);
  expect(
    drawerDurations!.length,
    `抽屉内存在动效时长：${JSON.stringify(drawerDurations)}`,
  ).toBeGreaterThan(0);
  expect(
    drawerDurations!.every((ms) => allowedDurations.has(ms)),
    `抽屉动效时长均来自令牌刻度：${JSON.stringify(drawerDurations)}`,
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(normalDrawer).toBeHidden({ timeout: 20_000 });

  // 6) 减弱动效：prefers-reduced-motion 下过渡/动画时长收敛（跨引擎 token 生效）
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.mv-wall .mv-card').first().click();
  const motionDrawer = page.locator('.mv-drawer');
  await expect(motionDrawer).toBeVisible({ timeout: 20_000 });
  const maxDuration = await page.evaluate(() => {
    const selectors = ['.mv-drawer', '.mv-drawer [role="dialog"]', '[data-overlay-root] > div'];
    let max = 0;
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (!element) continue;
      const style = getComputedStyle(element);
      for (const value of [
        ...style.transitionDuration.split(','),
        ...style.animationDuration.split(','),
      ]) {
        const parsed = Number.parseFloat(value.trim());
        if (Number.isFinite(parsed)) max = Math.max(max, parsed);
      }
    }
    return max;
  });
  expect(maxDuration, 'reduce 下抽屉过渡时长收敛（秒）').toBeLessThanOrEqual(0.02);

  // 6b) 查看↔编辑模式切换（out-in swap）同样必须收敛；采样抽屉内全部后代的时长
  await page.locator('.mv-drawer').getByRole('button', { name: '编辑' }).click();
  await expect(page.locator('#mv-title'), '已进入编辑态').toBeVisible({ timeout: 20_000 });
  const swapDuration = await page.evaluate(() => {
    const drawer = document.querySelector('.mv-drawer');
    if (!drawer) return null;
    let max = 0;
    for (const element of drawer.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      for (const value of [
        ...style.transitionDuration.split(','),
        ...style.animationDuration.split(','),
      ]) {
        const parsed = Number.parseFloat(value.trim());
        if (Number.isFinite(parsed)) max = Math.max(max, parsed);
      }
    }
    return max;
  });
  expect(swapDuration, 'reduce 下查看↔编辑过渡收敛（秒）').not.toBeNull();
  expect(swapDuration as number).toBeLessThanOrEqual(0.02);
  await page.keyboard.press('Escape');
  await expect(motionDrawer).toBeHidden({ timeout: 20_000 });
  await page.emulateMedia({ reducedMotion: null });

  expect(errors, '无运行时错误（交互冒烟）').toEqual([]);
}

/**
 * 跨引擎「大批量撤销」：删除标注（影响 6 个条目）→ 点撤销 → 分批恢复期间出现
 * sticky 进度 toast，完成后进度关闭、成功 toast、标注用量回补。
 */
export async function smokeBulkUndo(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

  await page.goto(process.env.CROSS_BROWSER_BASE ?? '', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '管理标注' }).click();
  const manage = page.getByRole('dialog', { name: '管理标注' });
  await expect(manage).toBeVisible({ timeout: 20_000 });
  await manage
    .locator('.mv-row', { hasText: '批量标注' })
    .getByRole('button', { name: '删除' })
    .click();
  const confirm = page.getByRole('dialog', { name: '删除标注「批量标注」？' });
  await expect(confirm).toBeVisible({ timeout: 20_000 });
  await confirm.getByRole('button', { name: '删除', exact: true }).click();
  await expect(confirm).toBeHidden({ timeout: 20_000 });
  const toast = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' });
  await expect(toast, '删除成功 toast').toBeVisible({ timeout: 20_000 });

  // 延迟逐媒体回写，制造可观测的进度窗口
  await page.route('**/api/media/*/marks', async (route) => {
    if (route.request().method() === 'PUT') {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await route.continue();
  });
  await toast.getByRole('button', { name: '撤销', exact: true }).click();
  const progress = page.locator('[data-toast-item]').filter({ hasText: '正在恢复标注关联' });
  await expect(progress, '分批撤销进度 toast').toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/已恢复标注/).first(), '撤销完成 toast').toBeVisible({
    timeout: 20_000,
  });
  await expect(progress, '完成后进度关闭').toHaveCount(0, { timeout: 20_000 });
  const usage = await page.evaluate(async () => {
    const response = await fetch('/api/marks');
    const json = (await response.json()) as { marks: Array<{ name: string; usageCount: number }> };
    return json.marks.find((mark) => mark.name === '批量标注')?.usageCount ?? 0;
  });
  expect(usage, '6 个条目的标注关联已回补').toBeGreaterThanOrEqual(6);

  // 第 2 段：撤销在「回写阶段」失败 → 错误 toast 重试必须复用已建定义（不重复建同名标注）
  await page.unroute('**/api/media/*/marks');
  await manage
    .locator('.mv-row', { hasText: '批量标注' })
    .getByRole('button', { name: '删除' })
    .click();
  const confirm2 = page.getByRole('dialog', { name: '删除标注「批量标注」？' });
  await expect(confirm2).toBeVisible({ timeout: 20_000 });
  await confirm2.getByRole('button', { name: '删除', exact: true }).click();
  await expect(confirm2).toBeHidden({ timeout: 20_000 });
  const deleteToast2 = page.locator('[data-toast-item]').filter({ hasText: '已删除标注' }).last();
  await expect(deleteToast2).toBeVisible({ timeout: 20_000 });

  let abortedOnce = false;
  await page.route('**/api/media/*/marks', async (route) => {
    if (route.request().method() === 'PUT' && !abortedOnce) {
      abortedOnce = true;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await deleteToast2.getByRole('button', { name: '撤销', exact: true }).click();
  const retryToast = page
    .locator('[data-toast-item]')
    .filter({ has: page.getByRole('button', { name: '重试', exact: true }) });
  await expect(retryToast, '回写失败 toast 带重试').toBeVisible({ timeout: 20_000 });
  await page.unroute('**/api/media/*/marks');

  // 跨引擎键盘路径：模态内不可达（焦点陷阱）→ 关模态 → Tab 到「重试」→ Enter
  await page.keyboard.press('Escape');
  await expect(manage).toBeHidden({ timeout: 20_000 });
  const retryButton = retryToast.getByRole('button', { name: '重试', exact: true });
  let reachedRetry = false;
  for (let index = 0; index < 150; index += 1) {
    await page.keyboard.press('Tab');
    if (await retryButton.evaluate((el) => el === document.activeElement)) {
      reachedRetry = true;
      break;
    }
  }
  expect(reachedRetry, '关闭模态后 Tab 可到达「重试」').toBe(true);
  await page.keyboard.press('Enter');
  // 不以 toast 文案为准（第一阶段的成功 toast 可能仍在 6s 窗口内）：用服务端关联数轮询确认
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
      { message: '重试后关联回补到 6 部', timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(6);
  const noDup = await page.evaluate(async () => {
    const response = await fetch('/api/marks');
    const json = (await response.json()) as { marks: Array<{ name: string }> };
    return json.marks.filter((mark) => mark.name === '批量标注').length;
  });
  expect(noDup, '重试复用已建定义（不重复建同名标注）').toBe(1);
  const usageAfterRetry = await page.evaluate(async () => {
    const response = await fetch('/api/marks');
    const json = (await response.json()) as { marks: Array<{ name: string; usageCount: number }> };
    return json.marks.find((mark) => mark.name === '批量标注')?.usageCount ?? 0;
  });
  expect(usageAfterRetry, '重试后关联仍为 6 部').toBeGreaterThanOrEqual(6);

  // 故意的网络 abort 会留下浏览器级 ERR_FAILED，控制台过滤后仍要求其余错误为空
  expect(
    errors.filter(
      (message) => !message.includes('ERR_FAILED') && !message.includes('Failed to load resource'),
    ),
    '无运行时错误（忽略故意 abort）',
  ).toEqual([]);
}
