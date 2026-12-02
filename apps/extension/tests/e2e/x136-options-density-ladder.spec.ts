/**
 * X136 — 密度阶梯（iOS 13 档断点）在**运行时**真的生效。
 *
 * 为什么需要这条：ADR-046/054 把排版与壳宽做成「4 档密度阶梯」（1920 / 2560 / 3200 三处断点上移），
 * ADR-076 又把壳宽收成 `--ui-shell-max` 令牌。但这些此前只在 CSS 里声明过——
 * **没有任何测试证明浏览器真的在这三档上切了值**。令牌写错档、媒体查询单位写错、
 * 或者壳宽被 Tailwind 类名顺序盖掉，静态门禁（`ds:check`）都看不出来：它只读源码字符串。
 *
 * 阅读口径（防空转）：
 *  - 壳宽读 `main` 的 computed `max-width`——`--ui-shell-max` 的唯一消费点；
 *  - 正文字号读**真实渲染**的 `text-ui-body` 元素的 computed `font-size`
 *    （读 `:root` 的 font-size 无意义，它不消费 `--ui-font-size-body`）；
 *  - 四档覆盖「第一档不得越档」：1600 必须仍是 1920 壳宽。
 */

import { expect, test } from './fixtures/extension-harness';

/** 视口宽 → 期望的壳宽与正文计算字号（ADR-046 D1 / ADR-054 / ADR-076）。 */
const TIERS = [
  { width: 1600, height: 900, shell: 1920, body: 14, name: '第一档（<1920）' },
  { width: 2000, height: 1000, shell: 2240, body: 16, name: '第二档（1920–2559）' },
  { width: 2700, height: 1200, shell: 2560, body: 18, name: '第三档（2560–3199）' },
  { width: 3300, height: 1400, shell: 2880, body: 20, name: '第四档（≥3200）' },
] as const;

const optionsUrl = (id: string): string => `chrome-extension://${id}/options.html#/overview`;

test('X136 密度阶梯：壳宽与正文字号在 1920/2560/3200 三档切换（读计算值）', async ({
  extPage,
  extensionId,
}) => {
  await extPage.setViewportSize({ width: TIERS[0].width, height: TIERS[0].height });
  await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
  await expect(extPage.locator('main')).toBeVisible({ timeout: 60_000 });
  // OverviewTab is async: the shell's `main` is visible before its content mounts.
  // Wait for the measured role element, otherwise a cold start reads `null` (full-suite regression).
  await expect(extPage.locator('[class~="text-ui-body"]').first()).toBeVisible({
    timeout: 60_000,
  });

  for (const tier of TIERS) {
    await extPage.setViewportSize({ width: tier.width, height: tier.height });
    // 同步生效，留一帧给布局与媒体查询重算
    await extPage.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
    );

    const density = await extPage.evaluate(() => {
      const main = document.querySelector('main');
      // `class~=` 按 token 精确匹配：`class*="text-ui-body"` 会先命中 `text-ui-body-sm`（13px）
      const bodyish = document.querySelector('[class~="text-ui-body"]');
      const root = getComputedStyle(document.documentElement);
      return {
        maxWidth: main ? getComputedStyle(main).maxWidth : null,
        fontSize: bodyish ? Number.parseFloat(getComputedStyle(bodyish).fontSize) : null,
        shellToken: root.getPropertyValue('--ui-shell-max').trim(),
        bodyToken: Number.parseFloat(root.getPropertyValue('--ui-font-size-body').trim()),
      };
    });

    // 1) 令牌在该档命中期望值（证明命中的是这一档，而不是某档漏写）
    expect(density.shellToken, `${tier.name} 的 --ui-shell-max`).toBe(`${tier.shell}px`);
    expect(density.bodyToken, `${tier.name} 的 --ui-font-size-body`).toBe(tier.body);

    // 2) 壳宽真的被消费（computed 值，不是源码字符串）
    expect(density.maxWidth, `${tier.name} 的 main computed max-width`).toBe(`${tier.shell}px`);

    // 3) 正文角色类真的跟着档位上移
    expect(density.fontSize, `${tier.name} 的 text-ui-body 计算字号`).toBe(tier.body);
  }
});

/**
 * 反向哨兵：窄视口下壳宽必须由 `w-full` 兜住（`max-width` 语义），不得塌陷或横向溢出。
 * 防的是「令牌写成 `width` 而不是 `max-width`」这类错法——它在宽屏下看不出来。
 */
test('X136 密度阶梯：320 宽度下壳宽由 w-full 兜住且无横向溢出', async ({
  extPage,
  extensionId,
}) => {
  await extPage.setViewportSize({ width: 320, height: 720 });
  await extPage.goto(optionsUrl(extensionId), { waitUntil: 'load' });
  await expect(extPage.locator('main')).toBeVisible({ timeout: 60_000 });

  const narrow = await extPage.evaluate(() => {
    const main = document.querySelector('main')!;
    return {
      mainWidth: Math.round(main.getBoundingClientRect().width),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      maxWidth: getComputedStyle(main).maxWidth,
    };
  });
  expect(narrow.mainWidth, '320 宽度下 main 应接近占满视口').toBeGreaterThan(280);
  expect(narrow.overflowX, '320 宽度下不得横向溢出').toBe(false);
  expect(narrow.maxWidth, '小视口下 max-width 仍是令牌值（由 w-full 兜住）').toBe('1920px');
});
